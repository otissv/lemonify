import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { pyramidInfoResponse } from '@/server/http/tile-response'

/**
 * `GET /api/preview-copies/results/<key>/info`: the size of an AI result, by
 * the key the pipeline gives it, as the browser engines draw from it, made
 * first when it is not made yet. A key always names the same picture.
 */
const serveResultInfo = protectedRoute<{ key: string }>(
  'default',
  async ({ request, params, actor, runtime }) =>
    pyramidInfoResponse(
      await runtime.app.previewCopies.resultInfo(
        actor,
        params.key,
        request.signal,
      ),
    ),
)

export const Route = createFileRoute('/api/preview-copies/results/$key/info')({
  server: { handlers: onlyMethods({ GET: serveResultInfo }) },
})
