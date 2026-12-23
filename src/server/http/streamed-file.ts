import { Readable } from 'node:stream'

import type { FileToSend } from '@/features/api/file-body'

import { streamResponse } from './stream-response.ts'
import type { FileToStream } from './stream-response.ts'

/** A file an endpoint answers with, which the API sends as it is read instead of holding it whole. */
export class StreamedFile implements FileToSend {
  readonly #file: FileToStream

  constructor(file: FileToStream) {
    this.#file = file
  }

  /** A picture held whole whose address always names the same one, so the browser keeps it. */
  static ofPicture(data: Uint8Array, mediaType: string): StreamedFile {
    return new StreamedFile({
      stream: Readable.from([data]),
      mediaType,
      bytes: data.length,
      immutable: true,
    })
  }

  response(): Response {
    return streamResponse(this.#file)
  }
}
