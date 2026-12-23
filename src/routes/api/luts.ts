import { createFileRoute } from '@tanstack/react-router'

import { onlyMethods } from '@/server/http/api-methods'
import { protectedRoute } from '@/server/http/route-guard'
import { guardLutUpload, receivedUpload } from '@/server/http/upload-guard'
import { toLutSummary } from '@/server/services/lut-service'

const CREATED = 201

/** `POST /api/luts`: the body is a cube LUT or a Hald PNG, with its name in `X-File-Name`. */
const importLut = protectedRoute<Record<string, never>>(
  'upload',
  async ({ request, actor, runtime }) => {
    const { app } = runtime
    const upload = guardLutUpload(
      receivedUpload(Object.fromEntries(request.headers), request.body),
      app.config.maxUploadBytes,
    )
    const lut = await app.luts.import(actor, upload.body, upload.fileName)
    return Response.json(
      { data: [toLutSummary(lut)], error: '' },
      { status: CREATED },
    )
  },
)

export const Route = createFileRoute('/api/luts')({
  server: { handlers: onlyMethods({ POST: importLut }) },
})
