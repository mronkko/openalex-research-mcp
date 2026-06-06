// Author identifier helpers for OpenAlex `authorships.author.id` filters.
//
// OpenAlex rejects ORCIDs under the `authorships.author.id` filter key (HTTP 400),
// and mixing `authorships.author.id` with `authorships.author.orcid` AND-combines
// them (intersection) rather than OR-ing. To OR-combine a mixed set of author IDs
// and ORCIDs, every value must be resolved to a bare OpenAlex `A…` ID first and
// placed under a single `authorships.author.id` value.

export type AuthorIdToken =
  | { kind: 'id'; value: string }
  | { kind: 'orcid'; value: string };

/** Minimal client surface needed to resolve ORCIDs (eases testing). */
export interface AuthorResolverClient {
  getEntity(entityType: string, id: string): Promise<any>;
}

/**
 * Classify a single author identifier as an OpenAlex ID or an ORCID.
 * Accepts bare IDs (`A5057205670`), OpenAlex URLs, bare ORCIDs
 * (`0000-0003-1643-9408`), and orcid.org URLs. Throws on anything else.
 */
export function normalizeAuthorIdToken(raw: string): AuthorIdToken {
  const v = (raw ?? '').trim();
  if (!v) throw new Error('Empty author identifier.');

  // OpenAlex author ID, bare or as a URL
  const idMatch = v.match(/(?:^|openalex\.org\/)(A\d+)$/i);
  if (idMatch) return { kind: 'id', value: idMatch[1].toUpperCase() };

  // ORCID, bare or as an orcid.org URL (0000-0000-0000-000X)
  const orcidMatch = v.match(/(?:^|orcid\.org\/)(\d{4}-\d{4}-\d{4}-\d{3}[\dX])$/i);
  if (orcidMatch) return { kind: 'orcid', value: orcidMatch[1].toUpperCase() };

  throw new Error(
    `Unrecognized author identifier: "${raw}". ` +
      `Expected an OpenAlex author ID (e.g. A5057205670), an ORCID, or a URL.`,
  );
}

/**
 * Resolve a list of author identifiers to bare OpenAlex `A…` IDs, suitable for
 * OR-combining under a single `authorships.author.id` filter. ORCIDs are looked
 * up via the authors endpoint (cached). Resolution fails fast on an unrecognized
 * token or an ORCID that does not resolve. The returned list is de-duplicated
 * while preserving first-seen order.
 */
export async function resolveAuthorIds(
  client: AuthorResolverClient,
  rawIds: string[],
): Promise<string[]> {
  const tokens = rawIds.map(normalizeAuthorIdToken);
  const resolved = await Promise.all(
    tokens.map(async (t) => {
      if (t.kind === 'id') return t.value;
      const author = await client.getEntity('authors', `orcid:${t.value}`);
      const aid = author?.id ? String(author.id).match(/A\d+/i)?.[0] : undefined;
      if (!aid) {
        throw new Error(`Could not resolve ORCID ${t.value} to an OpenAlex author ID.`);
      }
      return aid.toUpperCase();
    }),
  );
  return [...new Set(resolved)];
}
