import type { z } from 'zod'

import { appApi } from '@/features/api/app-api'
import type { DeletedLuts } from '@/features/luts/deleted-luts'
import type { ExportedLut, LutExportSchema } from '@/features/luts/lut-export'
import type {
  LutListQuery,
  LutSelection,
  StandardLutListQuery,
} from '@/features/luts/lut-requests'
import type { LutPage, LutSummary } from '@/features/luts/lut.schema'
import type { LutCategory } from '@/features/luts/standard-catalogue'
import type { NamedItem } from '@/features/pipeline/named-item'

/** The website's calls to the LUTs of the API, one for each endpoint it uses. An import has its own, which says how far it is (`upload-lut.ts`). */

export function listLuts(
  query: LutListQuery,
  signal?: AbortSignal,
): Promise<LutPage> {
  return appApi.luts.list({ query }, { signal })
}

export function listStandardLuts(
  query: StandardLutListQuery,
  signal?: AbortSignal,
): Promise<LutPage> {
  return appApi.luts.standard({ query }, { signal })
}

export function listLutCategories(
  signal?: AbortSignal,
): Promise<LutCategory[]> {
  return appApi.luts.categories(undefined, { signal })
}

/** The LUTs with these ids, the person's own and standard ones; one that does not exist is left out. */
export function lookUpLuts(ids: ReadonlyArray<string>): Promise<LutSummary[]> {
  return appApi.luts.lookUp({ query: { ids: ids.join(',') } })
}

export function getLutUsage(
  id: string,
  signal?: AbortSignal,
): Promise<NamedItem[]> {
  return appApi.luts.usage({ params: { id } }, { signal })
}

export function deleteLuts(luts: LutSelection): Promise<DeletedLuts> {
  return appApi.luts.delete({ body: luts })
}

export type LutExportRequest = z.input<typeof LutExportSchema>

/** Makes a LUT of a document's colour steps, which is kept in the library. */
export function exportLut(
  documentId: string,
  body: LutExportRequest,
): Promise<ExportedLut> {
  return appApi.documents.exportLut({ params: { id: documentId }, body })
}
