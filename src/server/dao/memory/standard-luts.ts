import {
  STANDARD_CATALOGUE,
  standardRecords,
} from '../../tools/standard-catalogue.ts'
import type { MemoryStore } from './store.ts'

/** The standard LUTs as the database holds them once it is brought up to date. */
export function seedStandardLuts(store: MemoryStore): void {
  for (const lut of standardRecords(STANDARD_CATALOGUE)) {
    store.luts.set(lut.id, lut)
  }
}
