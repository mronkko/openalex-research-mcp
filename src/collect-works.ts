// collect_works — sweep the complete, de-duplicated set of works matching a
// works-filter query. Handles two things search_works deliberately does not:
//   1. OR-list filters longer than the OpenAlex 100-value cap, by chunking the
//      single oversized list dimension into batches of <=100.
//   2. Full traversal of the result set via cursor pagination.
// Results are de-duplicated by work id across all batches/pages and bounded by a
// hard cap, with truncation reported back to the caller.
//
// Why cursor, not page (https://developers.openalex.org/guides/page-through-results):
// basic `page`/`per_page` paging is capped at the first 10,000 results
// (`page * per_page <= 10,000`), so it cannot return a complete sweep of a large
// set. Cursor paging (`cursor=*` then `meta.next_cursor`) has no such ceiling and
// is the method OpenAlex documents for traversing a full result set.

import { CONFIG } from './config.js';
import { FilterOptions, SearchOptions } from './openalex-client.js';
import { resolveAuthorIds, AuthorResolverClient } from './author-ids.js';

const OR_GROUP_LIMIT = CONFIG.OR_GROUP_LIMIT;

// Top-level fields read by summarizeWork() — selecting them keeps sweep payloads small.
export const COLLECT_SELECT = [
  'id', 'doi', 'title', 'display_name', 'publication_year', 'publication_date',
  'cited_by_count', 'type', 'authorships', 'primary_topic', 'open_access',
  'primary_location', 'best_oa_location', 'fwci', 'abstract_inverted_index',
];

/** Client surface collectWorks needs (eases testing). */
export interface CollectWorksClient extends AuthorResolverClient {
  getWorks(options: SearchOptions): Promise<{ meta?: { next_cursor?: string | null }; results?: any[] }>;
}

export interface CollectWorksParams {
  author_ids?: string[];
  source_ids?: string[];
  source_issns?: string[];
  from_year?: number;
  to_year?: number;
  type?: string;
  sort?: string;
  max_results?: number;
}

export interface CollectWorksOutcome {
  works: any[];
  meta: {
    returned: number;
    truncated: boolean;
    cap: number;
    batches: number;
    chunked_dimension: string | null;
  };
}

interface ListDimension {
  key: string;
  label: string;
  values: string[];
}

function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) out.push(arr.slice(i, i + size));
  return out;
}

/**
 * Build the non-list base filter (publication year range, type).
 */
function buildBaseFilter(params: CollectWorksParams): FilterOptions {
  const filter: FilterOptions = {};
  const { from_year, to_year, type } = params;
  if (from_year && to_year) filter['publication_year'] = `${from_year}-${to_year}`;
  else if (from_year) filter['publication_year'] = `>${from_year - 1}`;
  else if (to_year) filter['publication_year'] = `<${to_year + 1}`;
  if (type) filter['type'] = type;
  return filter;
}

export async function collectWorks(
  client: CollectWorksClient,
  params: CollectWorksParams,
): Promise<CollectWorksOutcome> {
  const cap = Math.min(
    params.max_results || CONFIG.MCP.COLLECT_DEFAULT_MAX_RESULTS,
    CONFIG.MCP.COLLECT_HARD_MAX_RESULTS,
  );

  // Resolve author identifiers (ORCIDs -> author IDs) before chunking.
  const resolvedAuthors = params.author_ids?.length
    ? await resolveAuthorIds(client, params.author_ids)
    : undefined;

  const dimensions: ListDimension[] = [];
  if (resolvedAuthors?.length) {
    dimensions.push({ key: 'authorships.author.id', label: 'author_ids', values: resolvedAuthors });
  }
  if (params.source_ids?.length) {
    dimensions.push({ key: 'primary_location.source.id', label: 'source_ids', values: params.source_ids });
  }
  if (params.source_issns?.length) {
    dimensions.push({ key: 'primary_location.source.issn', label: 'source_issns', values: params.source_issns });
  }

  const oversized = dimensions.filter((d) => d.values.length > OR_GROUP_LIMIT);
  if (oversized.length > 1) {
    throw new Error(
      `collect_works can chunk only one list dimension above ${OR_GROUP_LIMIT} values at a time, ` +
        `but these exceed it: ${oversized.map((d) => `${d.label} (${d.values.length})`).join(', ')}. ` +
        `Reduce one of them or split the request.`,
    );
  }

  const baseFilter = buildBaseFilter(params);
  // Non-oversized list dimensions are passed whole in every batch.
  for (const d of dimensions) {
    if (d.values.length <= OR_GROUP_LIMIT) baseFilter[d.key] = d.values.join('|');
  }

  const chunkedDim = oversized[0];
  const batchValueSets = chunkedDim
    ? chunk(chunkedDim.values, OR_GROUP_LIMIT)
    : [null]; // a single batch using baseFilter as-is

  const dedup = new Map<string, any>();
  let truncated = false;
  let batches = 0;

  for (const batchValues of batchValueSets) {
    batches++;
    const filter: FilterOptions = { ...baseFilter };
    if (chunkedDim && batchValues) filter[chunkedDim.key] = batchValues.join('|');

    let cursor: string | undefined = '*';
    while (cursor) {
      const resp = await client.getWorks({
        filter,
        sort: params.sort,
        select: COLLECT_SELECT,
        perPage: 200,
        cursor,
      });
      const results = resp.results || [];
      for (const w of results) {
        if (w?.id && !dedup.has(w.id)) dedup.set(w.id, w);
        if (dedup.size >= cap) { truncated = true; break; }
      }
      if (truncated) break;
      const next = resp.meta?.next_cursor;
      if (!next || results.length === 0) break;
      cursor = next;
    }
    if (truncated) break;
  }

  return {
    works: [...dedup.values()],
    meta: {
      returned: dedup.size,
      truncated,
      cap,
      batches,
      chunked_dimension: chunkedDim?.label ?? null,
    },
  };
}
