import { z } from 'zod'

import {
  OnnxRunsOn,
  onnxModelsFor,
} from '../../../src/lib/ai/onnx-catalogue.ts'
import { AiToolId } from '../../../src/features/ai/ai-tools.ts'
import { SELECTION_MODES } from '../../../src/features/painting/selection-modes.ts'
import { REMOVE_BACKGROUND_IMAGE } from '../../../src/features/ai/remove-background.ts'
import { JobFailedError } from '../../../src/server/errors.ts'
import { JobState } from '../../../src/server/jobs/job-types.ts'
import { PERCENT } from '../../../src/lib/numbers.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'

const FAILED = 'Remove background did not finish.'

function modelNames(): string {
  const names: string[] = []
  for (const model of onnxModelsFor(
    AiToolId.RemoveBackground,
    OnnxRunsOn.Server,
  ))
    names.push(model.name)
  return names.join(', ')
}

export const documentStepRemoveBackgroundCommand = defineAppCommand({
  name: 'document step remove-background',
  summary: "Add an AI matte of a pixel layer's subject to a step's mask",
  synopsis:
    '<documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength 0-100] [--preview <path>]',
  help: `Works out which pixels of a pixel layer are its subject with an AI model
(BiRefNet lite) on the server's GPU, and adds that matte to a step's mask as
one change that 'document undo' takes back, as Remove background does on the
website (AI tools decisions 1 and 5). The layer's own pixels are never
changed: the mask hides the background, and every mask tool can correct it.
A step with no mask is given one that shows only the subject.

The matte is worked out from pixel layer --from, the step itself when it is
a pixel layer. A layer's own mask is made from that layer only; a mask
layer, a pinned mask and the mask of a step that is not a layer take any
pixel layer, laid over the canvas where it lies. The matte is kept as an
image in the library, named ${REMOVE_BACKGROUND_IMAGE}, which the part reads
by its brightness. The model is downloaded the first time it is used.

Options:
  --from <layerId>            The pixel layer the matte is worked out from
  --model <name>              The model (default and only: ${modelNames()})
  --mode add|subtract|intersect
                              How the matte joins the mask (default add)
  --strength n                How strongly, 0 to 100 (default 100)
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    from: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
    mode: z.enum(SELECTION_MODES).default('add'),
    strength: z.coerce.number().min(0).max(PERCENT).default(PERCENT),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    from: { type: 'string' },
    model: { type: 'string' },
    mode: { type: 'string' },
    strength: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  run(context) {
    const { options } = context
    return withPreview(context, async () => {
      const { app, actor } = context
      const done = await withWorkers(app, async () => {
        const queued = await app.removeBackground.queue(actor, {
          documentId: options.documentId,
          stepId: options.stepId,
          fromId: options.from,
          model: options.model,
          mode: options.mode,
          strength: options.strength,
        })
        return app.jobs.waitFor(actor, queued.id)
      })
      if (done.state !== JobState.Done)
        throw new JobFailedError(done.error ?? FAILED)
      const document = await app.documents.get(actor, options.documentId)
      return { document }
    })
  },
})
