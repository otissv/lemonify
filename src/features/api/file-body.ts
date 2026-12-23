import { JSON_SCHEMA_REGISTRY } from '@orpc/zod/zod4'
import { z } from 'zod'

/** A file sent as a request's body: read as it arrives on the server, given whole by the browser. */
export type FileBody = ReadableStream<Uint8Array> | Blob

/** The body of an endpoint that takes a file; the service checks what it is. */
export const fileBodySchema = z.custom<FileBody>()

/** A file as the server answers with it: sent as it is read, never held whole. */
export interface FileToSend {
  response(): Response
}

/** The answer of an endpoint that gives a file, which the client gets as a Blob. */
export const fileAnswerSchema = z.custom<Blob>() as unknown as z.ZodType<
  Blob,
  FileToSend
>

for (const schema of [fileBodySchema, fileAnswerSchema]) {
  JSON_SCHEMA_REGISTRY.add(schema, {
    type: 'string',
    contentMediaType: 'application/octet-stream',
  })
}
