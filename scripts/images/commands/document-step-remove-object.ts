import { z } from 'zod'

import { AiToolId } from '../../../src/features/ai/ai-tools.ts'
import {
  OBJECT_REMOVAL_IMAGE,
  OBJECT_REMOVAL_LAYER_NAME,
} from '../../../src/features/ai/object-removal.ts'
import { defaultInpaintModel } from '../../../src/lib/ai/inpaint-catalogue.ts'
import { JobFailedError } from '../../../src/server/errors.ts'
import { JobKind, JobState } from '../../../src/server/jobs/job-types.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { waitForJob } from '../wait-for-job.ts'
import { areaImage, rectanglesFromFlags } from './fill-area-flags.ts'

const FAILED = 'Object removal did not finish.'

export const documentStepRemoveObjectCommand = defineAppCommand({
  name: 'document step remove-object',
  summary:
    'Remove what an area of a pixel layer shows, with AI, as a new layer above it',
  synopsis:
    '<documentId> <layerId> [--rect left,top,width,height]... [--area <path>] [--model <name>] [--preview <path>]',
  help: `Fills an area of a pixel layer with what was likely behind it, with an AI
model (LaMa) on the server's GPU, as Object removal does on the website (AI
tools decisions 16 to 20). The fill is added as a new pixel layer named
"${OBJECT_REMOVAL_LAYER_NAME}" just above the layer, placed as the layer is and
transparent outside the area, as one change that 'document undo' takes back;
the layer itself is never changed, and hiding or deleting the new layer brings
back what was there. The fill is kept as an image in the library, named
${OBJECT_REMOVAL_IMAGE}. The model is downloaded the first time it is used.

Give the area as rectangles, as an image, or both. Rectangles are in the
pixel layer's own pixels, from its top left corner ('document step
coordinates' converts from the canvas); write one that starts with a minus as
--rect=-3,4,10,10. The image is a greyscale PNG the size of the layer's own
pixels, white where to fill. The model fills one crop around the area, twice
its size across, scaled to 512 pixels and back, so a large area comes out
softer than a small one.

Options:
  --rect l,t,w,h              A rectangle to fill; give it more than once
  --area <path>               A PNG the size of the layer's pixels, white where to fill
  --model <name>              The model (default and only: ${defaultInpaintModel(AiToolId.ObjectRemoval).name})
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    layerId: z.string().min(1),
    rect: z.array(z.string()).default([]),
    area: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'layerId'],
  flags: {
    rect: { type: 'string', multiple: true },
    area: { type: 'string' },
    model: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  async run(context) {
    const { options } = context
    const rectangles = rectanglesFromFlags(options.rect)
    const mask = await areaImage(options.area)
    return withPreview(context, async () => {
      const { app, actor } = context
      const done = await withWorkers(app, async () => {
        const queued = await app.objectRemoval.queue(
          actor,
          {
            documentId: options.documentId,
            layerId: options.layerId,
            model: options.model,
            area: { strokes: [], rectangles },
          },
          mask,
        )
        return waitForJob(app, actor, queued.id)
      })
      if (done.state !== JobState.Done || done.result?.kind !== JobKind.AiLayer)
        throw new JobFailedError(done.error ?? FAILED)
      const document = await app.documents.get(actor, options.documentId)
      return { document, layerId: done.result.layerId }
    })
  },
})
