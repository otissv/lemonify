import { createFileRoute } from '@tanstack/react-router'
import { Readable } from 'node:stream'

import { LutFormatSchema } from '@/features/luts/lut-export'
import { NotFoundError } from '@/server/errors'
import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/** `GET /api/luts/<id>/<cube|hald>`: a library LUT as a file to download. */
const downloadLut = protectedRoute<{ id: string; format: string }>(
  'default',
  async ({ params, actor, runtime }) => {
    const format = LutFormatSchema.safeParse(params.format)
    if (!format.success) throw new NotFoundError('There is no such LUT file.')
    const file = await runtime.app.luts.file(actor, params.id, format.data)
    return streamResponse({
      stream: Readable.from([file.bytes]),
      mediaType: file.mediaType,
      bytes: file.bytes.byteLength,
      downloadAs: file.fileName,
      immutable: false,
    })
  },
)

export const Route = createFileRoute('/api/luts/$id/$format')({
  server: { handlers: onlyMethods({ GET: downloadLut }) },
})
