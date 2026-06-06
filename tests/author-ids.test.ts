import { describe, it, expect, vi } from 'vitest';
import { normalizeAuthorIdToken, resolveAuthorIds } from '../src/author-ids.js';

describe('normalizeAuthorIdToken', () => {
  it('classifies a bare OpenAlex author ID', () => {
    expect(normalizeAuthorIdToken('A5057205670')).toEqual({ kind: 'id', value: 'A5057205670' });
  });
  it('extracts the ID from an OpenAlex URL', () => {
    expect(normalizeAuthorIdToken('https://openalex.org/A5057205670')).toEqual({
      kind: 'id',
      value: 'A5057205670',
    });
  });
  it('classifies a bare ORCID', () => {
    expect(normalizeAuthorIdToken('0000-0003-1643-9408')).toEqual({
      kind: 'orcid',
      value: '0000-0003-1643-9408',
    });
  });
  it('classifies an orcid.org URL (incl. trailing X checksum)', () => {
    expect(normalizeAuthorIdToken('https://orcid.org/0000-0002-1825-009X')).toEqual({
      kind: 'orcid',
      value: '0000-0002-1825-009X',
    });
  });
  it('throws on an unrecognized token', () => {
    expect(() => normalizeAuthorIdToken('not-an-id')).toThrow(/Unrecognized author identifier/);
  });
  it('throws on empty/whitespace', () => {
    expect(() => normalizeAuthorIdToken('   ')).toThrow(/Empty author identifier/);
  });
});

describe('resolveAuthorIds', () => {
  it('passes through OpenAlex IDs without any lookup', async () => {
    const client = { getEntity: vi.fn() };
    const out = await resolveAuthorIds(client, ['A1', 'https://openalex.org/A2']);
    expect(out).toEqual(['A1', 'A2']);
    expect(client.getEntity).not.toHaveBeenCalled();
  });

  it('resolves ORCIDs to bare author IDs via getEntity', async () => {
    const client = {
      getEntity: vi.fn().mockResolvedValue({ id: 'https://openalex.org/A5057205670' }),
    };
    const out = await resolveAuthorIds(client, ['0000-0003-1643-9408']);
    expect(out).toEqual(['A5057205670']);
    expect(client.getEntity).toHaveBeenCalledWith('authors', 'orcid:0000-0003-1643-9408');
  });

  it('OR-combines a mix of IDs and ORCIDs, de-duplicating', async () => {
    const client = {
      getEntity: vi.fn().mockResolvedValue({ id: 'https://openalex.org/A1' }),
    };
    // ORCID resolves to A1, which is also passed directly -> de-duped to one
    const out = await resolveAuthorIds(client, ['A1', '0000-0003-1643-9408', 'A2']);
    expect(out).toEqual(['A1', 'A2']);
  });

  it('fails fast when an ORCID cannot be resolved', async () => {
    const client = { getEntity: vi.fn().mockResolvedValue({ id: undefined }) };
    await expect(resolveAuthorIds(client, ['0000-0003-1643-9408'])).rejects.toThrow(
      /Could not resolve ORCID 0000-0003-1643-9408/,
    );
  });
});
