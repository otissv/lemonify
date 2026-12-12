import { createFileRoute } from '@tanstack/react-router'
import { Readable } from 'node:stream'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/** `GET /api/portrait-depths/<digest>`: one of the User's Portrait focus depths, kept with their documents, as a grey PNG (AI tools decision 40). */
const serveDepth = protectedRoute<{ digest: string }>(
  'default',
  async ({ params, actor, runtime }) => {
    const png = await runtime.app.portraitFocus.depthPicture(
      actor,
      params.digest,
    )
    return streamResponse({
      stream: Readable.from([png]),
      mediaType: 'image/png',
      bytes: png.byteLength,
      immutable: true,
    })
  },
)

export const Route = createFileRoute('/api/portrait-depths/$digest')({
  server: { handlers: onlyMethods({ GET: serveDepth }) },
})
