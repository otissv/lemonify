import { fileSender } from '@/features/api/send-file'
import { sourceSummarySchema } from '@/features/documents/document'

/** Uploads an image from this computer as a Source. */
export const uploadSource = fileSender({
  path: '/images',
  answer: sourceSummarySchema,
  failed: 'The image could not be uploaded.',
})
