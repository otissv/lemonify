import { z } from 'zod'

import {
  DEFAULT_FUZZINESS,
  MAX_FUZZINESS,
  MAX_RANGE_COLOURS,
} from '../../../src/features/masks/colour-range.ts'
import { asStepMask } from '../../../src/features/masks/mask.ts'
import type { MaskStep, StepMask } from '../../../src/features/masks/mask.ts'
import { SELECTION_MODES } from '../../../src/features/painting/selection-modes.ts'
import type { PipelineStep } from '../../../src/features/pipeline/pipeline.ts'
import { PipelineStepKind } from '../../../src/features/pipeline/pipeline.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { PERCENT } from '../../../src/lib/numbers.ts'
import { defineAppCommand } from '../app-command.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { requireStep } from './document-step.ts'

const NO_MASK = 'That step has no mask to add to.'

/** Colours given as one flag, separated by commas. */
export const ColoursFlagSchema = z
  .string()
  .transform((text) => text.split(',').map((part) => part.trim()))

/** The step's mask with `part` added to the end of its list, as the website's Color Range adds it. */
function maskWithPart(step: PipelineStep, part: MaskStep): StepMask {
  if (step.kind === PipelineStepKind.MaskLayer)
    return asStepMask({ ...step.mask, steps: [...step.mask.steps, part] })
  if (step.mask === undefined) throw new ValidationError(NO_MASK)
  return { ...step.mask, steps: [...step.mask.steps, part] }
}

export const documentStepMaskColourRangeCommand = defineAppCommand({
  name: 'document step mask-colour-range',
  summary: "Add Color Range to a step's mask: show or hide by colour",
  synopsis:
    '<documentId> <stepId> --from <layerId> --colours <#rrggbb,...> [--fuzziness 0-200] [--mode add|subtract|intersect] [--strength 0-100] [--preview <path>]',
  help: `Adds Color Range to the end of a step's mask's list, or a mask layer's, as
one change that 'document undo' takes back, as Color Range in the mask's
options does on the website (masks decision 13). Each pixel shows fully where
pixel layer --from is one of the colours, and less the further its nearest
channel is from them, not at all past --fuzziness (default ${DEFAULT_FUZZINESS}). The
greys are worked out once from the layer as it is saved and kept as an image
in the library, named colour-range.png, which the part reads by its
brightness.

A layer's own mask takes its colours from that layer only; a mask layer, a
pinned mask and the mask of a step that is not a layer take them from any
pixel layer, laid over the canvas where that layer lies.

Options:
  --from <layerId>            The pixel layer whose colours are read
  --colours <#rrggbb,...>     1 to ${MAX_RANGE_COLOURS} colours, separated by commas
  --fuzziness n               How far from them a pixel still shows, 0 to ${MAX_FUZZINESS}
  --mode add|subtract|intersect
                              How the part joins the mask (default add)
  --strength n                How strongly, 0 to 100 (default 100)
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    from: z.string().min(1),
    colours: ColoursFlagSchema,
    fuzziness: z.coerce.number().int().optional(),
    mode: z.enum(SELECTION_MODES).default('add'),
    strength: z.coerce.number().min(0).max(PERCENT).default(PERCENT),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    from: { type: 'string' },
    colours: { type: 'string' },
    fuzziness: { type: 'string' },
    mode: { type: 'string' },
    strength: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  run(context) {
    const { options } = context
    return withPreview(context, async () => {
      const { app, actor } = context
      const current = await app.documents.get(actor, options.documentId)
      const step = requireStep(current, options.stepId)
      const part = await app.colourRange.maskPart(
        actor,
        current.id,
        step.id,
        options.from,
        {
          colours: options.colours,
          fuzziness: options.fuzziness ?? DEFAULT_FUZZINESS,
        },
        { mode: options.mode, strength: options.strength },
      )
      const document = await app.documents.change(
        actor,
        current.id,
        current.revision,
        { type: 'set-mask', stepId: step.id, mask: maskWithPart(step, part) },
      )
      return { document }
    })
  },
})
