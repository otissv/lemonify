import { z } from 'zod'

import { API_PREFIX } from '@/features/api/api-address'
import { sourceSummarySchema } from '@/features/documents/document'
import type { SourceSummary } from '@/features/documents/document'
import { TAB_HEADER } from '@/features/realtime/realtime-events'
import { TAB_ID } from '@/features/realtime/tab-id'

const UPLOAD_ENDPOINT = `${API_PREFIX}/images`
const UPLOAD_FAILED = 'The image could not be uploaded.'
const CREATED = 201

const refusalSchema = z.object({ error: z.string().min(1) })

/** How much of a file has been sent, in bytes. */
export type UploadProgress = { loaded: number; total: number }

class UploadError extends Error {
  constructor(message = UPLOAD_FAILED) {
    super(message)
    this.name = 'UploadError'
  }
}

function sourceFrom(status: number, text: string): SourceSummary {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new UploadError()
  }
  const source = sourceSummarySchema.safeParse(body)
  if (status === CREATED && source.success) return source.data
  throw new UploadError(refusalSchema.safeParse(body).data?.error)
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
    request.setRequestHeader(TAB_HEADER, TAB_ID)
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
