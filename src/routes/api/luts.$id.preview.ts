import { Readable } from 'node:stream'

import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/** `GET /api/luts/<id>/preview`: the preview picture through the LUT. */
const previewLut = protectedRoute<{ id: string }>(
  'preview',
  async ({ params, actor, runtime }) => {
    const picture = await runtime.app.luts.preview(actor, params.id)
    return streamResponse({
      stream: Readable.from([picture]),
      bytes: picture.byteLength,
      mediaType: 'image/webp',
      immutable: true,
    })
  },
)

export const Route = createFileRoute('/api/luts/$id/preview')({
  server: { handlers: onlyMethods({ GET: previewLut }) },
})
