import { z } from 'zod'

import type { SourceSummary } from '@/features/documents/document'

const UPLOAD_ENDPOINT = '/api/sources'
const UPLOAD_FAILED = 'The image could not be uploaded.'

const SourceSummarySchema = z.object({
  id: z.string(),
  fileName: z.string(),
  mediaType: z.string(),
  bytes: z.number(),
  width: z.number(),
  height: z.number(),
})

const UploadResponseSchema = z.object({
  data: z.array(SourceSummarySchema),
  error: z.string(),
})

/** How much of a file has been sent, in bytes. */
export type UploadProgress = { loaded: number; total: number }

class UploadError extends Error {
  constructor(message = UPLOAD_FAILED) {
    super(message)
    this.name = 'UploadError'
  }
}

function sourceFrom(status: number, text: string): SourceSummary {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch {
    throw new UploadError()
  }
  const parsed = UploadResponseSchema.safeParse(json)
  if (!parsed.success) throw new UploadError()
  const [source] = parsed.data.data
  const ok = status >= 200 && status < 300
  if (!ok || source === undefined) {
    throw new UploadError(parsed.data.error || UPLOAD_FAILED)
  }
  return source
}

/**
 * Uploads an image from this computer as a Source: the bytes go as the body,
 * the type and name as headers. It is sent with XMLHttpRequest, as fetch
 * cannot say how much of a request body has gone; `onProgress` hears it.
 */
export function uploadSource(
  file: File,
  onProgress?: (progress: UploadProgress) => void,
): Promise<SourceSummary> {
  return new Promise((resolve, reject) => {
    const request = new XMLHttpRequest()
    request.open('POST', UPLOAD_ENDPOINT)
    request.setRequestHeader('Content-Type', file.type)
    request.setRequestHeader('X-File-Name', encodeURIComponent(file.name))
    request.upload.onprogress = (event) => {
      if (event.lengthComputable) {
        onProgress?.({ loaded: event.loaded, total: event.total })
      }
    }
    request.onload = () => {
      try {
        resolve(sourceFrom(request.status, request.responseText))
      } catch (error) {
        reject(error)
      }
    }
    request.onerror = () => reject(new UploadError())
    request.onabort = () => reject(new UploadError())
    request.send(file)
  })
}
