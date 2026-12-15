import { z } from 'zod'

import {
  GENERATIVE_FILL_IMAGE,
  GENERATIVE_FILL_LAYER_NAME,
  MAX_PROMPT_LENGTH,
  MAX_SEED,
  SeedSchema,
} from '../../../src/features/ai/generative-fill.ts'
import { defaultGenerativeFillModel } from '../../../src/lib/ai/generative-fill-catalogue.ts'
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

const FAILED = 'Generative fill did not finish.'

export const documentStepGenerativeFillCommand = defineAppCommand({
  name: 'document step generative-fill',
  summary:
    'Paint what a prompt describes into an area of a pixel layer, with AI, as a new layer above it',
  synopsis:
    '<documentId> <layerId> --prompt <text> [--rect left,top,width,height]... [--area <path>] [--seed <n>] [--model <name>] [--preview <path>]',
  help: `Paints what the prompt describes into an area of a pixel layer, with an AI
model (Kandinsky 2.2 inpaint) on the server's GPU, as Generative fill does on
the website (AI tools decisions 99 to 105). The fill is added as a new pixel
layer named "${GENERATIVE_FILL_LAYER_NAME}" just above the layer, placed as
the layer is and transparent outside the area, as one change that 'document
undo' takes back; the layer itself is never changed. The fill is kept as an
image in the library, named ${GENERATIVE_FILL_IMAGE}. The model, about 6 GB,
is downloaded the first time it is used.

Give the area as rectangles, as an image, or both, as 'document step
remove-object' takes it: rectangles in the pixel layer's own pixels, from its
top left corner, and an image the size of the layer's own pixels, white where
to fill. The model fills one square crop around the area, twice its size
across and at least 384 pixels, scaled to 768 pixels and back.

The same prompt, area and seed give the same fill. Leave out --seed to get a
new one, as the website's "Try again" does; the seed used is printed, so a
fill can be made again.

The fill holds the GPU alone while it runs, so other GPU jobs wait for it; it
takes about a minute on the GPU, and several minutes when it runs on the CPU.

Options:
  --prompt <text>             What to paint into the area (at most ${MAX_PROMPT_LENGTH} characters)
  --rect l,t,w,h              A rectangle to fill; give it more than once
  --area <path>               A PNG the size of the layer's pixels, white where to fill
  --seed <n>                  A whole number from 0 to ${MAX_SEED}; a new one at random when left out
  --model <name>              The model (default and only: ${defaultGenerativeFillModel().name})
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    layerId: z.string().min(1),
    prompt: z.string().min(1),
    rect: z.array(z.string()).default([]),
    area: z.string().min(1).optional(),
    seed: z.coerce.number().pipe(SeedSchema).optional(),
    model: z.string().min(1).optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'layerId'],
  flags: {
    prompt: { type: 'string' },
    rect: { type: 'string', multiple: true },
    area: { type: 'string' },
    seed: { type: 'string' },
    model: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  async run(context) {
    const { options } = context
    const rectangles = rectanglesFromFlags(options.rect)
    const mask = await areaImage(options.area)
    return withPreview(context, async () => {
      const { app, actor } = context
      const { done, seed } = await withWorkers(app, async () => {
        const queued = await app.generativeFill.queue(
          actor,
          {
            documentId: options.documentId,
            layerId: options.layerId,
            model: options.model,
            area: { strokes: [], rectangles },
            prompt: options.prompt,
            seed: options.seed,
          },
          mask,
        )
        return {
          done: await waitForJob(app, actor, queued.job.id),
          seed: queued.seed,
        }
      })
      if (done.state !== JobState.Done || done.result?.kind !== JobKind.AiLayer)
        throw new JobFailedError(done.error ?? FAILED)
      const document = await app.documents.get(actor, options.documentId)
      return { document, layerId: done.result.layerId, seed }
    })
  },
})
