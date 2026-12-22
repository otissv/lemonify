import { JSON_SCHEMA_REGISTRY } from '@orpc/zod/zod4'
import { z } from 'zod'

/** A file sent as a request's body: read as it arrives on the server, given whole by the browser. */
export type FileBody = ReadableStream<Uint8Array> | Blob

/** The body of an endpoint that takes a file. */
export const fileBodySchema = z.custom<FileBody>(
  (value) => value instanceof ReadableStream || value instanceof Blob,
)

JSON_SCHEMA_REGISTRY.add(fileBodySchema, {
  type: 'string',
  contentMediaType: 'application/octet-stream',
})
