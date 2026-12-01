import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/**
 * `GET /api/preview-copies/results/<key>`: an AI result, by the key the
 * pipeline gives it, as the browser engines render from it, made first when
 * it is not made yet. A key always names the same picture, so its copy never
 * changes.
 */
const serveResultCopy = protectedRoute<{ key: string }>(
  'default',
  async ({ request, params, actor, runtime }) => {
    const opened = await runtime.app.previewCopies.openForResult(
      actor,
      params.key,
      request.signal,
    )
    return streamResponse({ ...opened, immutable: true })
  },
)

export const Route = createFileRoute('/api/preview-copies/results/$key')({
  server: { handlers: onlyMethods({ GET: serveResultCopy }) },
})
