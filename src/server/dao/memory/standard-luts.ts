import { LutCategorySchema } from '../../../features/luts/standard-lut.ts'
import catalogue from '../../../../migrations/standard-luts.json' with {
  type: 'json',
}
import type { MemoryStore } from './store.ts'

/** The standard LUTs as the database holds them after its migrations. */
export function seedStandardLuts(store: MemoryStore): void {
  for (const { id, name, category, contentHash, bytes } of catalogue) {
    store.luts.set(id, {
      id,
      name,
      contentHash,
      bytes,
      category: LutCategorySchema.parse(category),
      ownerId: null,
      dimension: 3,
      size: 17,
      createdAt: '2026-12-19T00:00:00.000Z',
    })
  }
}
