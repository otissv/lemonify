import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { pyramidInfoResponse } from '@/server/http/tile-response'

/** `GET /api/workflows/<id>/pictures/<key>/info`: the size of a full-size picture of a workflow diagram node that a job made as tiles for the browser engines to draw on (decision 37 of the browser preview to-do). */
const serveWorkflowPictureInfo = protectedRoute<{ id: string; key: string }>(
  'default',
  async ({ params, actor, runtime }) =>
    pyramidInfoResponse(
      await runtime.app.renders.workflowPictureInfo(
        actor,
        params.id,
        params.key,
      ),
    ),
)

export const Route = createFileRoute('/api/workflows/$id/pictures/$key/info')({
  server: { handlers: onlyMethods({ GET: serveWorkflowPictureInfo }) },
})
