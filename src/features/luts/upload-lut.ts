import { fileSender } from '@/features/api/send-file'
import { LutSummarySchema } from '@/features/luts/lut.schema'

/** Imports a cube LUT or a Hald PNG from this computer into the library. */
export const uploadLut = fileSender({
  path: '/luts',
  answer: LutSummarySchema,
  failed: 'The LUT could not be imported.',
})
