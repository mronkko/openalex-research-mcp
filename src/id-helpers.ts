// Identifier resolution helpers for OpenAlex filter values.
//
// These exist because the /authors endpoint rejects name-based institution
// filters (institutions.display_name etc. all return HTTP 400). Authors can
// only be filtered by institution *ID* (affiliations.institution.id) or ROR
// (last_known_institutions.ror), so an institution name must first be resolved
// to an ID via the autocomplete endpoint.

import { debug } from './config.js';

/** Minimal client surface needed for institution resolution (eases testing). */
export interface InstitutionResolverClient {
  autocomplete(entityType: string, query: string): Promise<any>;
}

export interface InstitutionFilter {
  key: string;
  value: string;
  /** Display name of the matched institution, when resolved by name via autocomplete. */
  display_name?: string;
}

/**
 * Resolve an institution reference (OpenAlex ID, OpenAlex URL, ROR, or name)
 * into the correct OpenAlex *authors* filter key/value pair.
 *
 * - Bare OpenAlex ID (`I27837315`) or OpenAlex URL → `affiliations.institution.id`
 * - ROR (bare `03vek6s52` or `https://ror.org/03vek6s52`) → `last_known_institutions.ror`
 * - Anything else is treated as a name and resolved via `autocomplete('institutions', …)`,
 *   taking the top hit's OpenAlex ID.
 *
 * Throws a clear error if a name cannot be resolved, so the caller fails fast
 * rather than silently dropping the filter.
 */
export async function resolveInstitutionFilter(
  client: InstitutionResolverClient,
  value: string,
): Promise<InstitutionFilter> {
  const v = value.trim();

  // OpenAlex institution ID, bare or as a URL
  const idMatch = v.match(/(?:^|openalex\.org\/)(I\d+)$/i);
  if (idMatch) {
    return { key: 'affiliations.institution.id', value: idMatch[1].toUpperCase() };
  }

  // ROR, bare or as a ror.org URL (9 chars: leading 0 + 8 alphanumerics)
  const rorMatch = v.match(/(?:^|ror\.org\/)(0[a-z0-9]{8})$/i);
  if (rorMatch) {
    return { key: 'last_known_institutions.ror', value: rorMatch[1].toLowerCase() };
  }

  // Otherwise treat as a name and resolve to an institution ID
  const res = await client.autocomplete('institutions', v);
  const hit = res?.results?.[0];
  const hitId = hit?.id ? String(hit.id).match(/(I\d+)/i)?.[1] : undefined;
  if (!hitId) {
    throw new Error(
      `Could not resolve institution "${value}" to an OpenAlex institution ID. ` +
        `Pass an OpenAlex institution ID (e.g. I27837315) or ROR for precision.`,
    );
  }
  debug(`resolveInstitutionFilter: "${value}" -> ${hitId} (${hit.display_name})`);
  return { key: 'affiliations.institution.id', value: hitId.toUpperCase(), display_name: hit.display_name };
}
