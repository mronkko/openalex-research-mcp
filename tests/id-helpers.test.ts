import { describe, it, expect, vi } from 'vitest';
import { resolveInstitutionFilter } from '../src/id-helpers.js';

describe('resolveInstitutionFilter', () => {
  it('passes through a bare OpenAlex institution ID without autocomplete', async () => {
    const client = { autocomplete: vi.fn() };
    const res = await resolveInstitutionFilter(client, 'I27837315');
    expect(res).toEqual({ key: 'affiliations.institution.id', value: 'I27837315' });
    expect(client.autocomplete).not.toHaveBeenCalled();
  });

  it('extracts the ID from an OpenAlex URL', async () => {
    const client = { autocomplete: vi.fn() };
    const res = await resolveInstitutionFilter(client, 'https://openalex.org/I27837315');
    expect(res).toEqual({ key: 'affiliations.institution.id', value: 'I27837315' });
    expect(client.autocomplete).not.toHaveBeenCalled();
  });

  it('routes a ROR (bare or URL) to last_known_institutions.ror', async () => {
    const client = { autocomplete: vi.fn() };
    expect(await resolveInstitutionFilter(client, '03vek6s52')).toEqual({
      key: 'last_known_institutions.ror',
      value: '03vek6s52',
    });
    expect(await resolveInstitutionFilter(client, 'https://ror.org/03vek6s52')).toEqual({
      key: 'last_known_institutions.ror',
      value: '03vek6s52',
    });
    expect(client.autocomplete).not.toHaveBeenCalled();
  });

  it('resolves a name via autocomplete to an institution ID', async () => {
    const client = {
      autocomplete: vi.fn().mockResolvedValue({
        results: [{ id: 'https://openalex.org/I136199984', display_name: 'Harvard University' }],
      }),
    };
    const res = await resolveInstitutionFilter(client, 'Harvard University');
    expect(res).toEqual({
      key: 'affiliations.institution.id',
      value: 'I136199984',
      display_name: 'Harvard University',
    });
    expect(client.autocomplete).toHaveBeenCalledWith('institutions', 'Harvard University');
  });

  it('throws a clear error when a name cannot be resolved', async () => {
    const client = { autocomplete: vi.fn().mockResolvedValue({ results: [] }) };
    await expect(resolveInstitutionFilter(client, 'Notareal University')).rejects.toThrow(
      /Could not resolve institution "Notareal University"/,
    );
  });
});
