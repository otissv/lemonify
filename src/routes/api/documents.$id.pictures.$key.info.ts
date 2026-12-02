import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { pyramidInfoResponse } from '@/server/http/tile-response'

/** `GET /api/documents/<id>/pictures/<key>/info`: the size of a full-size picture of the document that a job made as tiles for the browser engines to draw on (decisions 5 and 27 of the browser preview to-do). */
const servePictureInfo = protectedRoute<{ id: string; key: string }>(
  'default',
  async ({ params, actor, runtime }) =>
    pyramidInfoResponse(
      await runtime.app.renders.pictureInfo(actor, params.id, params.key),
    ),
)

export const Route = createFileRoute('/api/documents/$id/pictures/$key/info')({
  server: { handlers: onlyMethods({ GET: servePictureInfo }) },
})
