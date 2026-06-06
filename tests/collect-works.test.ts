import { describe, it, expect, vi } from 'vitest';
import { collectWorks } from '../src/collect-works.js';

/** Build a mock client whose getWorks returns a single page (no further cursor). */
function singlePageClient(handler: (opts: any) => any[]) {
  return {
    getEntity: vi.fn(),
    getWorks: vi.fn(async (opts: any) => ({ meta: { next_cursor: null }, results: handler(opts) })),
  };
}

describe('collectWorks', () => {
  it('chunks an oversized author list into batches of <=100 and de-dupes across batches', async () => {
    const ids = Array.from({ length: 250 }, (_, i) => `A${i + 1}`);
    const authorFilters: string[] = [];
    const client = {
      getEntity: vi.fn(),
      getWorks: vi.fn(async (opts: any) => {
        authorFilters.push(opts.filter['authorships.author.id']);
        // Each batch returns a shared work (tests dedupe) + a unique per-batch work
        return { meta: { next_cursor: null }, results: [{ id: 'Wshared' }, { id: `W${authorFilters.length}` }] };
      }),
    };

    const out = await collectWorks(client, { author_ids: ids });

    expect(out.meta.batches).toBe(3); // 100 + 100 + 50
    expect(out.meta.chunked_dimension).toBe('author_ids');
    authorFilters.forEach((v) => expect(v.split('|').length).toBeLessThanOrEqual(100));
    expect(out.works.map((w) => w.id).sort()).toEqual(['W1', 'W2', 'W3', 'Wshared']);
    expect(out.meta.returned).toBe(4);
    expect(out.meta.truncated).toBe(false);
    expect(client.getEntity).not.toHaveBeenCalled();
  });

  it('throws when more than one list dimension exceeds the 100-value limit', async () => {
    const big = (p: string) => Array.from({ length: 101 }, (_, i) => `${p}${i}`);
    const client = singlePageClient(() => []);
    await expect(
      collectWorks(client, { author_ids: big('A'), source_ids: big('S') }),
    ).rejects.toThrow(/only one list dimension/);
  });

  it('passes non-oversized list dimensions whole in a single batch', async () => {
    let captured: any;
    const client = singlePageClient((opts) => {
      captured = opts.filter;
      return [{ id: 'W1' }];
    });
    const out = await collectWorks(client, {
      author_ids: ['A1', 'A2'],
      source_ids: ['S1'],
      from_year: 2020,
      to_year: 2023,
    });
    expect(out.meta.batches).toBe(1);
    expect(out.meta.chunked_dimension).toBeNull();
    expect(captured['authorships.author.id']).toBe('A1|A2');
    expect(captured['primary_location.source.id']).toBe('S1');
    expect(captured['publication_year']).toBe('2020-2023');
  });

  it('stops at max_results and reports truncation', async () => {
    const client = singlePageClient(() =>
      Array.from({ length: 10 }, (_, i) => ({ id: `W${i}` })),
    );
    const out = await collectWorks(client, { source_ids: ['S1'], max_results: 5 });
    expect(out.meta.truncated).toBe(true);
    expect(out.works).toHaveLength(5);
    expect(out.meta.cap).toBe(5);
  });

  it('follows cursor pages within a batch until next_cursor is null', async () => {
    const client = {
      getEntity: vi.fn(),
      getWorks: vi.fn(async (opts: any) => {
        if (opts.cursor === '*') return { meta: { next_cursor: 'c2' }, results: [{ id: 'W1' }, { id: 'W2' }] };
        return { meta: { next_cursor: null }, results: [{ id: 'W3' }] };
      }),
    };
    const out = await collectWorks(client, { source_ids: ['S1'] });
    expect(out.works.map((w) => w.id)).toEqual(['W1', 'W2', 'W3']);
    expect(client.getWorks.mock.calls[0][0].cursor).toBe('*');
    expect(client.getWorks).toHaveBeenCalledTimes(2);
  });

  it('resolves ORCIDs to author IDs before building the filter', async () => {
    let captured: any;
    const client = {
      getEntity: vi.fn(async () => ({ id: 'https://openalex.org/A999' })),
      getWorks: vi.fn(async (opts: any) => {
        captured = opts.filter;
        return { meta: { next_cursor: null }, results: [] };
      }),
    };
    await collectWorks(client, { author_ids: ['0000-0003-1643-9408', 'A1'] });
    expect(client.getEntity).toHaveBeenCalledWith('authors', 'orcid:0000-0003-1643-9408');
    expect(captured['authorships.author.id']).toBe('A999|A1');
  });
});
