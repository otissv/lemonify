import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { tileAddressOf, tileResponse } from '@/server/http/tile-response'

/** `GET /api/documents/<id>/pictures/<key>/tiles/<level_column_row>`: one tile of a full-size picture of the document. */
const servePictureTile = protectedRoute<{
  id: string
  key: string
  tile: string
}>('default', async ({ params, actor, runtime }) =>
  tileResponse(
    await runtime.app.renders.pictureTile(
      actor,
      params.id,
      params.key,
      tileAddressOf(params.tile),
    ),
  ),
)

export const Route = createFileRoute(
  '/api/documents/$id/pictures/$key/tiles/$tile',
)({
  server: { handlers: onlyMethods({ GET: servePictureTile }) },
})
