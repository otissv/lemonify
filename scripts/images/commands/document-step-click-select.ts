import { z } from 'zod'

import { AiToolId } from '../../../src/features/ai/ai-tools.ts'
import { ClickPromptSchema } from '../../../src/features/ai/click-prompt.ts'
import type { ClickPrompt } from '../../../src/features/ai/click-prompt.ts'
import { CLICK_SELECT_IMAGE } from '../../../src/features/ai/click-select.ts'
import { SELECTION_MODES } from '../../../src/features/painting/selection-modes.ts'
import { defaultSegmentModel } from '../../../src/lib/ai/segment-catalogue.ts'
import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import { parseWithSchema } from '../../../src/lib/images/validation.ts'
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

const FAILED = 'Click to select did not finish.'
const NUMBER = String.raw`-?\d+(?:\.\d+)?`
const POINT = new RegExp(`^(${NUMBER}),(${NUMBER})$`)
const BOX = new RegExp(`^(${NUMBER}),(${NUMBER}),(${NUMBER}),(${NUMBER})$`)

/** The flags that say what to select, as the command line gives them. */
export interface PromptFlags {
  point?: ReadonlyArray<string>
  exclude?: ReadonlyArray<string>
  box?: string
}

function pointOf(
  text: string,
  include: boolean,
): ClickPrompt['points'][number] {
  const match = POINT.exec(text)
  if (match === null)
    throw new ImageOptionsError([
      `"${text}" is not a point: give it as x,y in the layer's own pixels.`,
    ])
  return { x: Number(match[1]), y: Number(match[2]), include }
}

function boxOf(text: string): unknown {
  const match = BOX.exec(text)
  if (match === null)
    throw new ImageOptionsError([
      `"${text}" is not a box: give it as left,top,width,height in the layer's own pixels.`,
    ])
  return {
    left: Number(match[1]),
    top: Number(match[2]),
    width: Number(match[3]),
    height: Number(match[4]),
  }
}

/** What to select, from --point, --exclude and --box, checked as the website's clicks are (AI tools decision 15). */
export function promptFromFlags(flags: PromptFlags): ClickPrompt {
  const points: unknown[] = []
  for (const text of flags.point ?? []) points.push(pointOf(text, true))
  for (const text of flags.exclude ?? []) points.push(pointOf(text, false))
  return parseWithSchema(ClickPromptSchema, {
    points,
    box: flags.box === undefined ? undefined : boxOf(flags.box),
  })
}

export const documentStepClickSelectCommand = defineAppCommand({
  name: 'document step click-select',
  summary: "Add what clicks on a pixel layer select to a step's mask, with AI",
  synopsis:
    '<documentId> <stepId> [--point x,y]... [--exclude x,y]... [--box left,top,width,height] [--from <layerId>] [--model <name>] [--mode add|subtract|intersect] [--strength 0-100] [--preview <path>]',
  help: `Selects an object on a pixel layer from points and a box, with an AI model
(SAM 2.1 tiny) on the server's GPU, and adds the selection to a step's mask as
one change that 'document undo' takes back, as Click to select does on the
website (AI tools decisions 12 to 15). The layer's own pixels are never
changed, and every mask tool can correct the result. A step with no mask is
given one that shows only what is selected.

Points and the box are in the pixel layer's own pixels, from its top left
corner ('document step coordinates' converts from the canvas); write one that
starts with a minus as --point=-3,4. Give at least
one --point on the object or a --box around it; --exclude leaves out what lies
under it. They can be combined.

The selection is worked out on pixel layer --from, the step itself when it is
a pixel layer. A layer's own mask is made from that layer only; a mask layer,
a pinned mask and the mask of a step that is not a layer take any pixel layer,
laid over the canvas where it lies. The selection is kept as an image in the
library, named ${CLICK_SELECT_IMAGE}, which the part reads by its brightness.
The model is downloaded the first time it is used.

Options:
  --point x,y                 A point on the object; give it more than once
  --exclude x,y               A point on what to leave out; more than once too
  --box l,t,w,h               A box around the object
  --from <layerId>            The pixel layer the selection is worked out on
  --model <name>              The model (default and only: ${defaultSegmentModel(AiToolId.ClickSelect).name})
  --mode add|subtract|intersect
                              How the selection joins the mask (default add)
  --strength n                How strongly, 0 to 100 (default 100)
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    point: z.array(z.string()).default([]),
    exclude: z.array(z.string()).default([]),
    box: z.string().optional(),
    from: z.string().min(1).optional(),
    model: z.string().min(1).optional(),
    mode: z.enum(SELECTION_MODES).default('add'),
    strength: z.coerce.number().min(0).max(PERCENT).default(PERCENT),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    point: { type: 'string', multiple: true },
    exclude: { type: 'string', multiple: true },
    box: { type: 'string' },
    from: { type: 'string' },
    model: { type: 'string' },
    mode: { type: 'string' },
    strength: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  run(context) {
    const { options } = context
    const prompt = promptFromFlags(options)
    return withPreview(context, async () => {
      const { app, actor } = context
      const done = await withWorkers(app, async () => {
        const queued = await app.clickSelect.queue(actor, {
          documentId: options.documentId,
          stepId: options.stepId,
          fromId: options.from,
          model: options.model,
          prompt,
          mode: options.mode,
          strength: options.strength,
        })
        return waitForJob(app, actor, queued.id)
      })
      if (done.state !== JobState.Done)
        throw new JobFailedError(done.error ?? FAILED)
      const document = await app.documents.get(actor, options.documentId)
      return { document }
    })
  },
})
