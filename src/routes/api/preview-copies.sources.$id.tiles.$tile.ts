import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { tileAddressOf, tileResponse } from '@/server/http/tile-response'

/**
 * `GET /api/preview-copies/sources/<id>/tiles/<level_column_row>`: one tile
 * of an uploaded image as the browser engines draw from it, a lossless WebP,
 * made first when the image's copy is not made yet.
 */
const serveSourceTile = protectedRoute<{ id: string; tile: string }>(
  'default',
  async ({ request, params, actor, runtime }) =>
    tileResponse(
      await runtime.app.previewCopies.sourceTile(
        actor,
        params.id,
        tileAddressOf(params.tile),
        request.signal,
      ),
    ),
)

export const Route = createFileRoute(
  '/api/preview-copies/sources/$id/tiles/$tile',
)({
  server: { handlers: onlyMethods({ GET: serveSourceTile }) },
})
