import { describe, it, expect } from 'vitest';
import { summarizeWork } from '../src/formatters.js';

describe('summarizeWork author objects', () => {
  const work = {
    id: 'https://openalex.org/W123',
    title: 'A study',
    authorships: [
      {
        author: {
          id: 'https://openalex.org/A5057205670',
          display_name: 'Daniel McNeish',
          orcid: 'https://orcid.org/0000-0003-1643-9408',
        },
        institutions: [{ display_name: 'Arizona State University' }],
      },
      {
        // author without an ORCID — should emit orcid: null
        author: {
          id: 'https://openalex.org/A5000000001',
          display_name: 'Jane Doe',
          orcid: null,
        },
        institutions: [{ display_name: 'University of Auckland' }],
      },
    ],
  };

  it('includes the author OpenAlex id and orcid', () => {
    const author = summarizeWork(work).authors[0];
    expect(author.id).toBe('https://openalex.org/A5057205670');
    expect(author.orcid).toBe('https://orcid.org/0000-0003-1643-9408');
    expect(author.name).toBe('Daniel McNeish');
  });

  it('emits null orcid when the author has none', () => {
    const author = summarizeWork(work).authors[1];
    expect(author.id).toBe('https://openalex.org/A5000000001');
    expect(author.orcid).toBeNull();
  });

  it('keeps institutions as display-name strings', () => {
    const author = summarizeWork(work).authors[0];
    expect(author.institutions).toEqual(['Arizona State University']);
  });

  it('tolerates a missing author object', () => {
    const author = summarizeWork({ authorships: [{ institutions: [] }] }).authors[0];
    expect(author.id).toBeUndefined();
    expect(author.orcid).toBeUndefined();
    expect(author.name).toBeUndefined();
  });
});
