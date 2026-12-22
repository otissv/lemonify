import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/** `GET /api/luts/<id>`: the stored LUT, as the browser engines read it. */
const serveLut = protectedRoute<{ id: string }>(
  'picture',
  async ({ params, actor, runtime }) => {
    const opened = await runtime.app.luts.open(actor, params.id)
    return streamResponse({
      stream: opened.stream,
      bytes: opened.bytes,
      mediaType: 'application/octet-stream',
      immutable: true,
    })
  },
)

export const Route = createFileRoute('/api/luts/$id')({
  server: { handlers: onlyMethods({ GET: serveLut }) },
})
