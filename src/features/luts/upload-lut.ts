import { z } from 'zod'

import { LutSummarySchema } from '@/features/luts/lut.schema'
import type { LutSummary } from '@/features/luts/lut.schema'

const ENDPOINT = '/api/luts'
const IMPORT_FAILED = 'The LUT could not be imported.'

const ResponseSchema = z.object({
  data: z.array(LutSummarySchema),
  error: z.string(),
})

export class LutImportError extends Error {
  override name = 'LutImportError'
}

/** Imports a cube LUT or a Hald PNG from this computer into the library: the file goes as the body, its name as a header. */
export async function uploadLut(file: File): Promise<LutSummary> {
  const response = await fetch(ENDPOINT, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/octet-stream',
      'X-File-Name': encodeURIComponent(file.name),
    },
    body: file,
  })
  const parsed = ResponseSchema.safeParse(
    await response.json().catch(() => undefined),
  )
  if (!parsed.success) throw new LutImportError(IMPORT_FAILED)
  const [lut] = parsed.data.data
  if (!response.ok || lut === undefined) {
    throw new LutImportError(parsed.data.error || IMPORT_FAILED)
  }
  return lut
}
