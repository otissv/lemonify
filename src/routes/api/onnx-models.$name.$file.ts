import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { streamResponse } from '@/server/http/stream-response'

/** `GET /api/onnx-models/<name>/<file>`: one file of a model the browser runs (AI tools decisions 11 and 12), from the server's checked copy. */
const serveBrowserModelFile = protectedRoute<{ name: string; file: string }>(
  'default',
  async ({ params, runtime }) =>
    streamResponse(
      await runtime.app.onnxModels.browserFile(params.name, params.file),
    ),
)

export const Route = createFileRoute('/api/onnx-models/$name/$file')({
  server: { handlers: onlyMethods({ GET: serveBrowserModelFile }) },
})
