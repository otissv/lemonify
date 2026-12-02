import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { pyramidInfoResponse } from '@/server/http/tile-response'

/**
 * `GET /api/preview-copies/sources/<id>/info`: the size of an uploaded image
 * as the browser engines draw from it, in tiles (decisions 4 and 27 of the
 * browser preview to-do), made first when it is not made yet. The image never
 * changes, so neither does the answer.
 */
const serveSourceInfo = protectedRoute<{ id: string }>(
  'default',
  async ({ request, params, actor, runtime }) =>
    pyramidInfoResponse(
      await runtime.app.previewCopies.sourceInfo(
        actor,
        params.id,
        request.signal,
      ),
    ),
)

export const Route = createFileRoute('/api/preview-copies/sources/$id/info')({
  server: { handlers: onlyMethods({ GET: serveSourceInfo }) },
})
