import type {
  StandardCatalogue,
  StandardLutEntry,
} from '@/features/luts/standard-catalogue'

export function entryFixture(
  change: Partial<StandardLutEntry> = {},
): StandardLutEntry {
  return {
    id: 'standard-a',
    name: 'Warm 01',
    description: 'Warm colours.',
    category: 'cinematic',
    subcategory: 'warm',
    source: 'q-ddl',
    file: 'q-ddl/a.lut.gz',
    contentHash: 'a'.repeat(64),
    dimension: 3,
    size: 17,
    bytes: 58_992,
    ...change,
  }
}

export function catalogueFixture(
  change: Partial<StandardCatalogue> = {},
): StandardCatalogue {
  return {
    sources: {
      'q-ddl': {
        name: 'Q-DDL Color LUTs',
        description: 'Q-DDL free colour LUTs',
        author: 'Q-DDL',
        licence: 'CC BY 4.0',
        licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
        source: 'https://example.org/luts',
        changes: 'Renamed.',
      },
    },
    categories: [
      {
        id: 'cinematic',
        label: 'Cinematic',
        subcategories: [
          { id: 'warm', label: 'Warm' },
          { id: 'cool', label: 'Cool' },
        ],
      },
      { id: 'empty', label: 'Empty', subcategories: [] },
    ],
    luts: [entryFixture()],
    ...change,
  }
}
