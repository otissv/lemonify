import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { tileAddressOf, tileResponse } from '@/server/http/tile-response'

/** `GET /api/preview-copies/results/<key>/tiles/<level_column_row>`: one tile of an AI result as the browser engines draw from it. */
const serveResultTile = protectedRoute<{ key: string; tile: string }>(
  'default',
  async ({ request, params, actor, runtime }) =>
    tileResponse(
      await runtime.app.previewCopies.resultTile(
        actor,
        params.key,
        tileAddressOf(params.tile),
        request.signal,
      ),
    ),
)

export const Route = createFileRoute(
  '/api/preview-copies/results/$key/tiles/$tile',
)({
  server: { handlers: onlyMethods({ GET: serveResultTile }) },
})
