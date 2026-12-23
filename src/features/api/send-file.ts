import { z } from 'zod'

import { API_PREFIX } from '@/features/api/api-address'
import { TAB_HEADER } from '@/features/realtime/realtime-events'
import { TAB_ID } from '@/features/realtime/tab-id'

const CREATED = 201
const UNKNOWN_TYPE = 'application/octet-stream'

const refusalSchema = z.object({ error: z.string().min(1) })

/** How much of a file has been sent, in bytes. */
export type UploadProgress = { loaded: number; total: number }

/** Sends a file, telling `onProgress` how much has gone. */
export type SendFile<T> = (
  file: File,
  onProgress?: (progress: UploadProgress) => void,
) => Promise<T>

class UploadError extends Error {
  override name = 'UploadError'
}

type FileEndpoint<T> = {
  /** Where the API takes the file, such as `/images`. */
  path: `/${string}`
  answer: z.ZodType<T>
  /** What to say when the server does not say why. */
  failed: string
}

function answerFrom<T>(
  { answer, failed }: FileEndpoint<T>,
  status: number,
  text: string,
): T {
  let body: unknown
  try {
    body = JSON.parse(text)
  } catch {
    throw new UploadError(failed)
  }
  const parsed = answer.safeParse(body)
  if (status === CREATED && parsed.success) return parsed.data
  throw new UploadError(refusalSchema.safeParse(body).data?.error ?? failed)
}

/**
 * Sends files from this computer to an endpoint of the API: the bytes go as
 * the body, the type and name as headers. They are sent with XMLHttpRequest,
 * as fetch cannot say how much of a request body has gone.
 */
export function fileSender<T>(endpoint: FileEndpoint<T>): SendFile<T> {
  return (file, onProgress) =>
    new Promise((resolve, reject) => {
      const fail = (): void => reject(new UploadError(endpoint.failed))
      const request = new XMLHttpRequest()
      request.open('POST', API_PREFIX + endpoint.path)
      request.setRequestHeader('Content-Type', file.type || UNKNOWN_TYPE)
      request.setRequestHeader(TAB_HEADER, TAB_ID)
      request.setRequestHeader('X-File-Name', encodeURIComponent(file.name))
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          onProgress?.({ loaded: event.loaded, total: event.total })
        }
      }
      request.onload = () => {
        try {
          resolve(answerFrom(endpoint, request.status, request.responseText))
        } catch (error) {
          reject(error)
        }
      }
      request.onerror = fail
      request.onabort = fail
      request.send(file)
    })
}
