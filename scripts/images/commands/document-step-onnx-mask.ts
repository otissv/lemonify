import { z } from 'zod'

import { AI_TOOLS, AiToolId } from '../../../src/features/ai/ai-tools.ts'
import { MASK_TOOL_IMAGES } from '../../../src/features/ai/mask-tool-images.ts'
import type { OnnxMaskToolId } from '../../../src/features/ai/onnx-mask.ts'
import { SELECTION_MODES } from '../../../src/features/painting/selection-modes.ts'
import {
  OnnxRunsOn,
  onnxModelsFor,
} from '../../../src/lib/ai/onnx-catalogue.ts'
import { PERCENT } from '../../../src/lib/numbers.ts'
import { JobFailedError } from '../../../src/server/errors.ts'
import { JobState } from '../../../src/server/jobs/job-types.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { waitForJob } from '../wait-for-job.ts'

/** What differs between the ONNX mask tools' commands: their name and what they say. */
interface OnnxMaskCommandText {
  name: string
  summary: string
  /** What the tool works out and how it joins the mask, before the help every such command shares. */
  intro: string
}

function modelNames(tool: OnnxMaskToolId): string {
  const names: string[] = []
  for (const model of onnxModelsFor(tool, OnnxRunsOn.Server))
    names.push(model.name)
  return names.join(', ')
}

/** The command of an ONNX mask tool (AI tools decisions 1, 5 and 21 to 23): it queues the tool on the server's GPU and waits for its change. */
function onnxMaskCommand(tool: OnnxMaskToolId, text: OnnxMaskCommandText) {
  const label = AI_TOOLS[tool].label
  return defineAppCommand({
    name: text.name,
    summary: text.summary,
    synopsis:
      '<documentId> <stepId> [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength 0-100] [--preview <path>]',
    help: `${text.intro}

The plane is worked out from pixel layer --from, the step itself when it is
a pixel layer. A layer's own mask is made from that layer only; a mask
layer, a pinned mask and the mask of a step that is not a layer take any
pixel layer, laid over the canvas where it lies. The plane is kept as an
image in the library, named ${MASK_TOOL_IMAGES[tool]}, which the part reads
by its brightness. The model is downloaded the first time it is used.

Options:
  --from <layerId>            The pixel layer the plane is worked out from
  --model <name>              The model (default and only: ${modelNames(tool)})
  --mode add|subtract|intersect
                              How the plane joins the mask (default add)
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
          const queued = await app.onnxMasks.queue(actor, {
            tool,
            documentId: options.documentId,
            stepId: options.stepId,
            fromId: options.from,
            model: options.model,
            mode: options.mode,
            strength: options.strength,
          })
          return waitForJob(app, actor, queued.id)
        })
        if (done.state !== JobState.Done)
          throw new JobFailedError(done.error ?? `${label} did not finish.`)
        const document = await app.documents.get(actor, options.documentId)
        return { document }
      })
    },
  })
}

export const documentStepRemoveBackgroundCommand = onnxMaskCommand(
  AiToolId.RemoveBackground,
  {
    name: 'document step remove-background',
    summary: "Add an AI matte of a pixel layer's subject to a step's mask",
    intro: `Works out which pixels of a pixel layer are its subject with an AI model
(BiRefNet lite) on the server's GPU, and adds that matte to a step's mask as
one change that 'document undo' takes back, as Remove background does on the
website (AI tools decisions 1 and 5). The layer's own pixels are never
changed: the mask hides the background, and every mask tool can correct it.
A step with no mask is given one that shows only the subject.`,
  },
)

export const documentStepSkySelectionCommand = onnxMaskCommand(
  AiToolId.SkySelection,
  {
    name: 'document step sky-selection',
    summary: "Add an AI selection of a pixel layer's sky to a step's mask",
    intro: `Works out which pixels of a pixel layer are sky with an AI model
(Sky-Segmentation) on the server's GPU, and adds it to a step's mask as one
change that 'document undo' takes back, as Sky selection does on the website
(AI tools decisions 31 to 34): the sky is white and everything else black,
so the step shows on the sky. The model sees the picture at 320 × 320, and
the selection is scaled back to the layer's size. The layer's own pixels are
never changed, and every mask tool can correct the result; use --mode
subtract on a mask that shows everything to keep the land instead. A step
with no mask is given one that shows only the sky.`,
  },
)

export const documentStepFaceSelectionCommand = onnxMaskCommand(
  AiToolId.FaceSelection,
  {
    name: 'document step face-selection',
    summary: "Add an AI selection of a pixel layer's faces to a step's mask",
    intro: `Finds the faces of a pixel layer with an AI model (YuNet) on the
server's GPU, and adds them to a step's mask as one change that 'document
undo' takes back, as Face selection does on the website (AI tools decisions
50 to 54): each face is covered by a white ellipse a quarter larger than the
face, with a soft edge, and everything else is black, so the step shows on
the faces. To blur the faces for privacy, give a Blur step this mask. The
model sees a 640 × 640 square, so the whole picture is searched and then
overlapping tiles of 640 and 320 pixels, which finds the small faces of a
crowd. The layer's own pixels are never changed, and every mask tool can
correct the result. A step with no mask is given one that shows only the
faces.`,
  },
)

export const documentStepPersonSelectionCommand = onnxMaskCommand(
  AiToolId.PersonSelection,
  {
    name: 'document step person-selection',
    summary: "Add an AI selection of a pixel layer's people to a step's mask",
    intro: `Works out which pixels of a pixel layer are people, hair included,
with an AI model (BiRefNet portrait) on the server's GPU, and adds them to a
step's mask as one change that 'document undo' takes back, as Person
selection does on the website (AI tools decisions 46 to 48): the people are
white and everything else black, so the step shows on the people. The model
sees the picture at 1024 × 1024, and the selection is scaled back to the
layer's size. It runs only on the server. The layer's own pixels are never
changed, and every mask tool can correct the result; use --mode subtract on
a mask that shows everything to keep the background instead. A step with no
mask is given one that shows only the people.`,
  },
)

export const documentStepDepthMapCommand = onnxMaskCommand(AiToolId.DepthMap, {
  name: 'document step depth-map',
  summary: "Add an AI depth map of a pixel layer to a step's mask",
  intro: `Works out how near each pixel of a pixel layer is with an AI model (Depth
Anything V2 Small) on the server's GPU, and adds it to a step's mask as one
change that 'document undo' takes back, as Depth map does on the website (AI
tools decisions 21 to 24): the nearest pixels are white and the farthest
black, so the step shows most on what is near. The depth is relative to
the picture, not in metres. The model sees the picture with its long side at
518 pixels, and the depth is scaled back to the layer's size. The layer's own
pixels are never changed, and every mask tool can correct the result; use
--mode subtract on a mask that shows everything to keep what is far instead.
A step with no mask is given one that shows only what is near.`,
})
