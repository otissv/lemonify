import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/** `GET /api/onnx-models/<name>`: a model the browser runs (AI tools decision 11), from the server's checked copy. */
const serveBrowserModel = protectedRoute<{ name: string }>(
  'default',
  async ({ params, runtime }) =>
    streamResponse(
      await runtime.app.removeBackground.browserModel(params.name),
    ),
)

export const Route = createFileRoute('/api/onnx-models/$name')({
  server: { handlers: onlyMethods({ GET: serveBrowserModel }) },
})
