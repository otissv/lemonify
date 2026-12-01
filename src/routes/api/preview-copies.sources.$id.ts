import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/**
 * `GET /api/preview-copies/sources/<id>`: the uploaded image as the browser
 * engines render from it, a lossless WebP at most the preview size, made
 * first when it is not made yet. The image never changes, so neither does
 * its copy.
 */
const serveSourceCopy = protectedRoute<{ id: string }>(
  'default',
  async ({ request, params, actor, runtime }) => {
    const opened = await runtime.app.previewCopies.openForSource(
      actor,
      params.id,
      request.signal,
    )
    return streamResponse({ ...opened, immutable: true })
  },
)

export const Route = createFileRoute('/api/preview-copies/sources/$id')({
  server: { handlers: onlyMethods({ GET: serveSourceCopy }) },
})
