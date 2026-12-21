import catalogue from '../../../standard-luts/catalogue.json' with {
  type: 'json',
}
import { StandardCatalogueSchema } from '../../features/luts/standard-catalogue.ts'
import type { StandardCatalogue } from '../../features/luts/standard-catalogue.ts'
import type { StandardLutRecord } from '../dao/lut-dao.ts'

/** When standard LUTs count as added, so their order never depends on when a database was filled. */
const SHIPPED_AT = '2026-12-19T00:00:00.000Z'

/** The LUTs that ship with Lemonify. A catalogue that does not add up stops the app at start. */
export const STANDARD_CATALOGUE: StandardCatalogue =
  StandardCatalogueSchema.parse(catalogue)

/** The catalogue's LUTs as the database holds them. */
export function standardRecords({
  luts,
}: StandardCatalogue): StandardLutRecord[] {
  return luts.map((lut) => ({
    id: lut.id,
    ownerId: null,
    category: lut.category,
    subcategory: lut.subcategory,
    description: lut.description,
    contentHash: lut.contentHash,
    name: lut.name,
    dimension: lut.dimension,
    size: lut.size,
    bytes: lut.bytes,
    createdAt: SHIPPED_AT,
  }))
}
