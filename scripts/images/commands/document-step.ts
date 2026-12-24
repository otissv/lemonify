import { z } from 'zod'

import { LutInput } from '../../../src/features/luts/lut-lookup.ts'
import { createLutStep } from '../../../src/features/luts/lut-step.ts'
import { MaskSchema, REVEAL_ALL } from '../../../src/features/masks/mask.ts'
import type { Mask } from '../../../src/features/masks/mask.ts'

import { AiToolId, aiToolSchema } from '../../../src/features/ai/ai-tools.ts'
import type { DocumentChange } from '../../../src/features/pipeline/document-change.ts'
import { layerSettingsSchema } from '../../../src/features/pipeline/layer.ts'
import type { LayerSettings } from '../../../src/features/pipeline/layer.ts'
import {
  createDocumentLayerStep,
  createPixelLayerStep,
  createWorkflowLayerStep,
  isLayerStep,
  layerKind,
} from '../../../src/features/pipeline/layer-kinds.ts'
import { stepBlendSchema } from '../../../src/features/pipeline/step-blend.ts'
import { PortraitFocusSettingsSchema } from '../../../src/features/portrait-focus/portrait-focus.ts'
import {
  COLOUR_LAYER_KIND,
  GRADIENT_LAYER_KIND,
  fillLayerFromSettings,
  fillOfKind,
  isFillLayer,
  splitFillSettings,
} from '../../../src/features/pipeline/fill-layer-kinds.ts'
import type { FillLayerStep } from '../../../src/features/pipeline/fill-layer-kinds.ts'
import {
  childSteps,
  createAiStep,
  createGroupStep,
  createMaskLayerStep,
  createSharpStep,
  findStep,
  isContainerStep,
  isGroupMember,
} from '../../../src/features/pipeline/pipeline.ts'
import { PipelineStepKind } from '../../../src/features/pipeline/pipeline.ts'
import type {
  GroupMember,
  LeafStep,
  PipelineStep,
} from '../../../src/features/pipeline/pipeline.ts'
import type { DocumentView } from '../../../src/features/documents/document.ts'
import { ValidationError } from '../../../src/server/errors.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { runAiSteps } from '../run-ai-steps.ts'
import { addWorkflowCommand } from './create-from.ts'
import type { AppCommandContext } from '../app-command.ts'
import {
  MASK_FLAGS_HELP,
  maskFlagsChange,
  transferChange,
  transferSource,
} from './step-mask-flags.ts'

const id = z.string().min(1)
const json = z.record(z.string(), z.json())
const JSON_VALUE = 'JSON: inline, @file.json, or - for stdin'

type StepContext<T> = AppCommandContext<T>

/** Applies one change to the document as it is now and prints the result. */
export function change<
  T extends { documentId: string; preview?: string | undefined },
>(
  context: StepContext<T>,
  build: (current: DocumentView) => DocumentChange | Promise<DocumentChange>,
) {
  return withPreview(context, async () => {
    const { app, actor, options } = context
    const current = await app.documents.get(actor, options.documentId)
    const document = await app.documents.change(
      actor,
      options.documentId,
      current.revision,
      await build(current),
    )
    return { document }
  })
}

/** What a step is looked up in: a document, or the recipe of a LUT. */
type StepHolder = Pick<DocumentView, 'pipeline'>

export function requireStep(current: StepHolder, stepId: string): PipelineStep {
  const found = findStep(current.pipeline, stepId)
  if (found === undefined)
    throw new ValidationError('That step is not in the pipeline.')
  return found.step
}

/** How many steps sit where a step is added: in the group or embedded document layer `parentId`, or at the top level. */
export function placesIn(
  current: StepHolder,
  parentId: string | undefined,
): number {
  const steps = childSteps(current.pipeline, parentId)
  if (steps === undefined) {
    throw new ValidationError(
      'That step is not a group or an embedded document layer.',
    )
  }
  return steps.length
}

export function newStep(input: {
  op?: string
  options?: Record<string, z.infer<ReturnType<typeof z.json>>>
  blend?: Record<string, z.infer<ReturnType<typeof z.json>>>
  ai?: AiToolId
  settings?: Record<string, z.infer<ReturnType<typeof z.json>>>
  pixelLayer?: { source: string | undefined }
  documentLayer?: string
  workflowLayer?: { workflowId: string; source: string | undefined }
  maskLayer?: Mask
  fillLayer?: FillLayerStep['kind']
  lut?: { lutId: string; input: LutInput | undefined }
}): LeafStep {
  if (input.lut !== undefined) {
    const step = createLutStep(input.lut.lutId)
    return {
      ...step,
      input: input.lut.input ?? step.input,
      ...(input.blend === undefined
        ? {}
        : { blend: stepBlendSchema.parse(input.blend) }),
    }
  }
  if (input.maskLayer !== undefined) return createMaskLayerStep(input.maskLayer)
  if (input.fillLayer !== undefined) {
    return fillLayerFromSettings(input.fillLayer, input.settings ?? {})
  }
  const layerSettings = (): LayerSettings =>
    layerSettingsSchema.parse(input.settings ?? {})
  if (input.pixelLayer !== undefined) {
    return {
      ...createPixelLayerStep(input.pixelLayer.source),
      ...layerSettings(),
    }
  }
  if (input.documentLayer !== undefined) {
    return {
      ...createDocumentLayerStep(input.documentLayer),
      ...layerSettings(),
    }
  }
  if (input.workflowLayer !== undefined) {
    const { workflowId, source } = input.workflowLayer
    return {
      ...createWorkflowLayerStep(workflowId, source),
      ...layerSettings(),
    }
  }
  if (input.op !== undefined) {
    const step = createSharpStep(input.op, input.options ?? {})
    if (input.blend === undefined) return step
    return { ...step, blend: stepBlendSchema.parse(input.blend) }
  }
  return createAiStep(
    aiToolSchema({}).parse({ tool: input.ai, settings: input.settings }),
  )
}

export const documentStepAddCommand = defineAppCommand({
  name: 'document step add',
  summary:
    'Add a Sharp, AI, LUT, pixel layer, document layer, workflow layer, mask layer, gradient layer or colour layer step, or a workflow, to a document',
  synopsis:
    '<documentId> (--op <name> [--options <json>] [--blend <json>] | --ai <tool> --settings <json> | --lut <lutId> [--lut-input <srgb|linear>] [--blend <json>] | --pixel-layer [--source <sourceId>] [--settings <json>] | --document-layer <documentId> [--settings <json>] | --workflow-layer <workflowId> [--source <sourceId>] [--settings <json>] | --mask-layer [--mask <json>] | --gradient-layer [--settings <json>] | --colour-layer [--settings <json>] | --workflow <workflowId> [--source <sourceId>]) [--index <n>] [--into <stepId>] [--preview <path>]',
  help: `Adds a step to the end of the pipeline, or at --index. A Sharp step is an operation by name
(\`${'pnpm images sharp --help'}\` and \`pnpm images schema sharp\` list them) with its
options; an AI step names a tool (${Object.values(AiToolId).join(', ')}) and its settings; an image
layer is an image drawn on the document's canvas, on top of everything before it
(the steps after a layer act on the picture with the layer in it). Give it a
--source, or leave the source out for an empty pixel layer, which keeps its
settings and draws nothing until \`document step set <id> <stepId> --source\`
gives it an image. Pixel layer settings, all optional: opacity
(0-100), blend (normal, multiply, screen, overlay, darken, lighten,
colour-dodge, colour-burn, hard-light, soft-light, difference, exclusion), fit
(inside, original, contain, cover, stretch), scale (1-1000), rotation
(-180 to 180), anchor (centre or a compass point such as northwest), x and y
(whole pixels). Boolean and joinChannel steps name their own second image.

A document layer draws another of your documents, as it is now and at its own
canvas size, and changes when that document does; a workflow layer draws one
of your workflows on the --source in its input layer (none: without an input),
at the size its canvas gives. Both take the pixel layer settings. A layer
cannot lead back to the document that holds it, and everything nested,
counting the documents and workflows layers use, goes at most 8 deep. A
document or workflow that a layer uses cannot be deleted until the layer is
removed.

A LUT step looks each colour of the picture before it up in one of your
library LUTs (\`lut list\`). --lut-input says which colour space the LUT expects,
srgb (the default) or linear; its --blend opacity says how much of the LUT shows.

A mask layer makes everything below it transparent where its mask is black,
partly where grey, and leaves the steps after it alone. In an embedded document
layer it masks only that picture; in a group it acts as if the group were not
there. Its --mask (default: shows everything) is a list of steps worked out in
order from black, over the canvas: shapes, gradients and library images added,
taken away or intersected, then invert, feather, grow, blur, levels and curves,
and a density (100 hides fully, 0 hides nothing). \`pnpm images schema
"document step add"\` describes it.

A gradient layer and a colour layer are fill layers: each covers the whole of
the layer, the canvas at its natural size, with what its settings give, so it
stays editable. Their --settings take the fill beside the pixel layer settings.
A gradient layer's fill is type (linear or radial), from and to (where it
starts and ends, [across, down] as a percentage of the canvas from -1000 to
1000: [0,50] is the middle of the left edge) and stops (2 to 16 colour stops,
each {"colour":"#rrggbb","at":0-100}, in order); it starts as black to white
from left to right. A colour layer's fill is a colour (#rrggbb), black to
start; how much it covers is the layer's opacity, e.g.
'{"colour":"#ff8000","opacity":50}'. A layer mask limits where either shows.

A resize with a width, a height and the cover fit can crop to its subject:
its position "subject" (Smart crop, AI tools decisions 55 to 59) has U²-Net
find the main subject of the picture before the step, and Sharp's Attention
then chooses the crop inside the subject's box, e.g. --op resize --options
'{"width":1080,"height":1350,"position":"subject"}'. U²-Net's matte of that
picture is worked out by \`document step run\`, like an AI step's result, and
kept, so a new width, height or fit uses it again; until then the step waits
and the document cannot be exported.

A filter or colour step can be blended with the picture as it was before the
step: --blend takes a mode (the same as a layer's blend) and an opacity (0-100),
e.g. '{"mode":"multiply","opacity":50}'.

Options:
  --op <name>          A Sharp operation, e.g. blur or resize
  --options <json>     The operation's options (${JSON_VALUE})
  --blend <json>       Blend of a filter, colour or LUT step: mode and opacity (${JSON_VALUE})
  --ai <tool>          An AI tool
  --lut <lutId>        Add a LUT step using this library LUT
  --lut-input <space>  The colour space the LUT expects: srgb or linear
  --pixel-layer        Add a pixel layer
  --document-layer <id>
                       Add a layer that draws this document
  --workflow-layer <id>
                       Add a layer that draws this workflow on --source
  --mask-layer         Add a mask layer
  --mask <json>        The mask layer's mask (${JSON_VALUE})
  --gradient-layer     Add a gradient layer; --settings gives its fill and placement
  --colour-layer       Add a colour layer; --settings gives its colour and placement
  --workflow <id>      Add a copy of this workflow as an embedded document layer
                       named after it; --source fills its input layer (none: empty)
  --source <sourceId>  The source the new pixel layer shows (none: an empty layer),
                       or the image in a workflow layer's input layer
  --settings <json>    The tool's settings, or the layer's (${JSON_VALUE})
  --index <n>          Where to put the step (default: the end)
  --into <stepId>      Put the step inside this group or embedded document layer
                       (the index counts inside it); groups and embedded
                       document layers nest, up to 8 deep
${PREVIEW_HELP}`,
  shape: {
    documentId: id,
    op: z.string().min(1).optional(),
    options: json.optional(),
    blend: json.optional(),
    ai: z.enum(AiToolId).optional(),
    lut: id.optional(),
    lutInput: z.enum(LutInput).optional(),
    settings: json.optional(),
    pixelLayer: z.boolean().default(false),
    source: id.optional(),
    workflow: id.optional(),
    documentLayer: id.optional(),
    workflowLayer: id.optional(),
    maskLayer: z.boolean().default(false),
    mask: MaskSchema.optional(),
    gradientLayer: z.boolean().default(false),
    colourLayer: z.boolean().default(false),
    index: z.coerce.number().int().nonnegative().optional(),
    into: id.optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId'],
  flags: {
    op: { type: 'string' },
    options: { type: 'string', json: true },
    blend: { type: 'string', json: true },
    ai: { type: 'string' },
    lut: { type: 'string' },
    'lut-input': { type: 'string' },
    settings: { type: 'string', json: true },
    'pixel-layer': { type: 'boolean' },
    source: { type: 'string' },
    workflow: { type: 'string' },
    'document-layer': { type: 'string' },
    'workflow-layer': { type: 'string' },
    'mask-layer': { type: 'boolean' },
    mask: { type: 'string', json: true },
    'gradient-layer': { type: 'boolean' },
    'colour-layer': { type: 'boolean' },
    index: { type: 'string' },
    into: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  async run(context) {
    const {
      op,
      options,
      blend,
      ai,
      settings,
      pixelLayer,
      source,
      index,
      into,
      workflow,
      documentLayer,
      workflowLayer,
      maskLayer,
      mask,
      gradientLayer,
      colourLayer,
      lut,
      lutInput,
    } = context.options
    const given = [
      op,
      ai,
      lut,
      pixelLayer ? true : undefined,
      documentLayer,
      workflowLayer,
      maskLayer ? true : undefined,
      gradientLayer ? true : undefined,
      colourLayer ? true : undefined,
      workflow,
    ].filter((value) => value !== undefined)
    if (given.length !== 1) {
      throw new ValidationError(
        'Give one of --op, --ai, --lut, --pixel-layer, --document-layer, --workflow-layer, --mask-layer, --gradient-layer, --colour-layer or --workflow.',
      )
    }
    if (mask !== undefined && !maskLayer) {
      throw new ValidationError('--mask goes with --mask-layer.')
    }
    if (workflow !== undefined) {
      return withPreview(context, async () => ({
        document: await addWorkflowCommand(context.app, context.actor, {
          ...context.options,
          workflow,
        }),
      }))
    }
    if (blend !== undefined && op === undefined && lut === undefined) {
      throw new ValidationError('--blend goes with --op or --lut.')
    }
    if (lutInput !== undefined && lut === undefined) {
      throw new ValidationError('--lut-input goes with --lut.')
    }
    if (source !== undefined && !pixelLayer && workflowLayer === undefined) {
      throw new ValidationError(
        '--source goes with --pixel-layer, --workflow-layer or --workflow.',
      )
    }
    const step = newStep({
      op,
      options,
      blend,
      ai,
      settings,
      ...(pixelLayer ? { pixelLayer: { source } } : {}),
      ...(documentLayer === undefined ? {} : { documentLayer }),
      ...(workflowLayer === undefined
        ? {}
        : { workflowLayer: { workflowId: workflowLayer, source } }),
      ...(maskLayer ? { maskLayer: mask ?? REVEAL_ALL } : {}),
      ...(gradientLayer ? { fillLayer: GRADIENT_LAYER_KIND } : {}),
      ...(colourLayer ? { fillLayer: COLOUR_LAYER_KIND } : {}),
      ...(lut === undefined ? {} : { lut: { lutId: lut, input: lutInput } }),
    })
    return change(context, (current) => ({
      type: 'add-step',
      step,
      index: index ?? placesIn(current, into),
      ...(into === undefined ? {} : { parentId: into }),
    }))
  },
})

export const documentStepRemoveCommand = defineAppCommand({
  name: 'document step remove',
  summary: 'Remove a step from a document',
  synopsis: '<documentId> <stepId> [--preview <path>]',
  help: `Removes the step from the pipeline; it can be undone.

Options:
${PREVIEW_HELP}`,
  shape: { documentId: id, stepId: id, ...PREVIEW_SHAPE },
  positionals: ['documentId', 'stepId'],
  flags: PREVIEW_FLAGS,
  run: (context) =>
    change(context, () => ({
      type: 'remove-step',
      stepId: context.options.stepId,
    })),
})

export const documentStepMoveCommand = defineAppCommand({
  name: 'document step move',
  summary: 'Move a step to another place in the pipeline',
  synopsis: '<documentId> <stepId> <to> [--into <stepId>] [--preview <path>]',
  help: `Moves the step so it sits at position <to> (counting from 0) among the other steps.
With --into the position counts inside that group or embedded document layer,
which moves the step into it (or within it), at any depth; without it the step
goes to the top level. A group or an embedded document layer moves with
everything in it. A group cannot hold an embedded document layer, and nothing
can go inside itself.

Options:
  --into <stepId>      Move the step into this group or embedded document layer
${PREVIEW_HELP}`,
  shape: {
    documentId: id,
    stepId: id,
    to: z.coerce.number().int().nonnegative(),
    into: id.optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId', 'to'],
  flags: { ...PREVIEW_FLAGS, into: { type: 'string' } },
  run: (context) =>
    change(context, () => ({
      type: 'move-step',
      stepId: context.options.stepId,
      to: context.options.to,
      ...(context.options.into === undefined
        ? {}
        : { parentId: context.options.into }),
    })),
})

export const documentStepSetCommand = defineAppCommand({
  name: 'document step set',
  summary:
    "Replace a step's options, blend, settings, image, LUT, mask or clip",
  synopsis:
    '<documentId> <stepId> (--options <json> | --blend <json> | --settings <json> | --source <sourceId> | --clear-source | [--lut <lutId> | --no-lut] [--lut-input <srgb|linear>] | --embedded-document <on|off> | [--mask <json>] [--mask-enabled <on|off>] [--mask-pinned <on|off>] | --no-mask | --mask-from-selection <reveal|hide> | --mask-from-transparency | --copy-mask-from <stepId> | --move-mask-from <stepId> | --clipped <on|off>) [--preview <path>]',
  help: `Replaces the options of a Sharp step, the blend of a filter or colour step,
the settings of an AI step or of a layer (every setting not given goes back to
its default), the fill of a gradient or colour layer (its --settings with only
fill settings: those given replace the fill's, the rest are kept), or the image of a pixel layer or of a workflow layer, which
goes in its workflow's input layer (--source, or --clear-source to leave it
empty); a document layer has no
image of its own. A blend of {} takes the blend away.

A LUT step takes --lut to use another library LUT, --no-lut to have none, and
--lut-input for the colour space the LUT expects. Its opacity and blend mode
are set with --blend.

A group takes --embedded-document on to become an embedded document layer: a
document inside this one, with a blank canvas the size of its parent's, which
its steps draw on and act on; the result is placed on the parent like a layer.
Its --settings are where and how it is placed (the same as a layer's: opacity,
blend, fit, scale, rotation, anchor, x, y). With --embedded-document off it
goes back to being a group, whose steps are part of the picture around it, and
its placement is dropped; one that holds an embedded document layer cannot,
since a group cannot hold one. An embedded document layer with no layer that
is on is a picture with nothing in it.

--clipped on clips the step to the step below it in its pipeline or group (a
clipping mask): it is shown only where that step, drawn alone, has pixels.
Several steps in a row can be clipped to the same step. A step below that
draws no pixels of its own (a filter or an AI step) clips by its own mask, and
clips nothing when it has none. The lowest step has nothing to clip to.
--clipped off takes the clip away. Give it on its own.

Options:
  --options <json>     New options for a Sharp step (${JSON_VALUE})
  --blend <json>       New blend, mode and opacity, for a filter or colour step (${JSON_VALUE})
  --settings <json>    New settings for an AI step or a layer (${JSON_VALUE})
  --source <sourceId>  The source a pixel layer or a workflow layer's input layer shows
  --clear-source       Take the image away and leave the layer empty
  --lut <lutId>        The library LUT a LUT step uses
  --no-lut             Take the LUT away from a LUT step
  --lut-input <space>  The colour space a LUT step's LUT expects: srgb or linear
  --embedded-document <on|off>  Whether a group is an embedded document layer
  --clipped <on|off>   Whether the step is clipped to the step below it
${MASK_FLAGS_HELP}
${PREVIEW_HELP}`,
  shape: {
    documentId: id,
    stepId: id,
    options: json.optional(),
    blend: json.optional(),
    settings: json.optional(),
    source: id.optional(),
    clearSource: z.boolean().default(false),
    lut: id.optional(),
    noLut: z.boolean().default(false),
    lutInput: z.enum(LutInput).optional(),
    embeddedDocument: z.enum(['on', 'off']).optional(),
    mask: MaskSchema.optional(),
    noMask: z.boolean().default(false),
    maskEnabled: z.enum(['on', 'off']).optional(),
    maskPinned: z.enum(['on', 'off']).optional(),
    maskFromSelection: z.enum(['reveal', 'hide']).optional(),
    maskFromTransparency: z.boolean().default(false),
    copyMaskFrom: z.string().min(1).optional(),
    moveMaskFrom: z.string().min(1).optional(),
    clipped: z.enum(['on', 'off']).optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: {
    ...PREVIEW_FLAGS,
    options: { type: 'string', json: true },
    blend: { type: 'string', json: true },
    settings: { type: 'string', json: true },
    source: { type: 'string' },
    'clear-source': { type: 'boolean' },
    lut: { type: 'string' },
    'no-lut': { type: 'boolean' },
    'lut-input': { type: 'string' },
    'embedded-document': { type: 'string' },
    mask: { type: 'string', json: true },
    'no-mask': { type: 'boolean' },
    'mask-enabled': { type: 'string' },
    'mask-pinned': { type: 'string' },
    'mask-from-selection': { type: 'string' },
    'mask-from-transparency': { type: 'boolean' },
    'copy-mask-from': { type: 'string' },
    'move-mask-from': { type: 'string' },
    clipped: { type: 'string' },
  },
  run: (context) =>
    change(context, async (current) => {
      const {
        copyMaskFrom,
        moveMaskFrom,
        stepId,
        options,
        blend,
        settings,
        source,
        clearSource,
        embeddedDocument,
        mask,
        noMask,
        maskEnabled,
        maskPinned,
        maskFromSelection,
        maskFromTransparency,
        clipped,
        lut,
        noLut,
        lutInput,
      } = context.options
      if (clipped !== undefined) {
        if (givenBesides(context.options, 'clipped'))
          throw new ValidationError('Give --clipped on its own.')
        return { type: 'set-clipped', stepId, clipped: clipped === 'on' }
      }
      if (source !== undefined && clearSource) {
        throw new ValidationError('Give --source or --clear-source, not both.')
      }
      const step = requireStep(current, stepId)
      if (lut !== undefined || noLut || lutInput !== undefined) {
        const given = context.options
        return lutChange(step, given)
      }
      if (maskFromTransparency) {
        if (givenBesides(context.options, 'maskFromTransparency'))
          throw new ValidationError('Give --mask-from-transparency on its own.')
        const made = await context.app.transparencyMasks.mask(
          context.actor,
          current.id,
          step.id,
        )
        return { type: 'set-mask', stepId, mask: made }
      }
      const from = transferSource(copyMaskFrom, moveMaskFrom)
      if (from !== undefined) {
        const others = [options, blend, settings, source, embeddedDocument]
        const maskFlags = [mask, maskEnabled, maskPinned, maskFromSelection]
        if (
          clearSource ||
          noMask ||
          [...others, ...maskFlags].some((given) => given !== undefined)
        )
          throw new ValidationError(
            'Give --copy-mask-from or --move-mask-from on its own.',
          )
        const moved = await context.app.masks.transferredMask(
          context.actor,
          current.id,
          from.stepId,
          step.id,
        )
        return transferChange(from, step.id, moved)
      }
      const masked = maskFlagsChange(step, {
        mask,
        noMask,
        maskEnabled,
        maskPinned,
        maskFromSelection,
      })
      if (masked !== undefined) {
        const others = [options, blend, settings, source, embeddedDocument]
        if (clearSource || others.some((given) => given !== undefined))
          throw new ValidationError(
            'Give --mask, --no-mask, --mask-enabled, --mask-pinned and --mask-from-selection without the other settings.',
          )
        return masked
      }
      return setChange(step, {
        options,
        blend,
        settings,
        source: clearSource ? null : source,
        embeddedDocument,
      })
    }),
})

const NOT_SETTINGS: ReadonlySet<string> = new Set([
  'user',
  'documentId',
  'stepId',
  ...Object.keys(PREVIEW_SHAPE),
])

/** Whether a set flag other than `alone` (and --preview) was given. */
function givenBesides(
  options: Record<string, unknown>,
  alone: string,
): boolean {
  for (const [name, value] of Object.entries(options)) {
    if (name === alone || NOT_SETTINGS.has(name)) continue
    if (value !== undefined && value !== false) return true
  }
  return false
}

const LUT_FLAGS: ReadonlySet<string> = new Set(['lut', 'noLut', 'lutInput'])

/** The change of a LUT step's LUT and input, each kept unless given. */
export function lutChange(
  step: PipelineStep,
  given: Record<string, unknown> & {
    lut?: string | undefined
    noLut: boolean
    lutInput?: LutInput | undefined
  },
): DocumentChange {
  if (step.kind !== PipelineStepKind.Lut) {
    throw new ValidationError(
      '--lut, --no-lut and --lut-input go with a LUT step.',
    )
  }
  for (const [name, value] of Object.entries(given)) {
    if (LUT_FLAGS.has(name) || NOT_SETTINGS.has(name)) continue
    if (value !== undefined && value !== false) {
      throw new ValidationError(
        'Give --lut, --no-lut and --lut-input without the other settings.',
      )
    }
  }
  if (given.lut !== undefined && given.noLut) {
    throw new ValidationError('Give --lut or --no-lut, not both.')
  }
  return {
    type: 'set-lut',
    stepId: step.id,
    lutId: given.noLut ? null : (given.lut ?? step.lutId ?? null),
    input: given.lutInput ?? step.input,
  }
}

type Given = {
  options: Record<string, z.infer<ReturnType<typeof z.json>>> | undefined
  blend: Record<string, z.infer<ReturnType<typeof z.json>>> | undefined
  settings: Record<string, z.infer<ReturnType<typeof z.json>>> | undefined
  /** An image for a pixel layer; null takes it away. */
  source: string | null | undefined
  embeddedDocument: 'on' | 'off' | undefined
}

function requireGiven<T>(value: T | undefined, flag: string, what: string): T {
  if (value === undefined) {
    throw new ValidationError(`Give ${flag} for ${what}.`)
  }
  return value
}

/** A fill layer's new fill when its settings name only fill settings, or undefined when they name only placement settings. */
function fillChange(
  step: FillLayerStep,
  settings: Readonly<Record<string, unknown>>,
): DocumentChange | undefined {
  const { fill, placement } = splitFillSettings(step.kind, settings)
  const fillGiven = Object.keys(fill).length > 0
  if (!fillGiven) return undefined
  if (Object.keys(placement).length > 0) {
    throw new ValidationError(
      `Give a ${layerKind(step).title.toLowerCase()}'s fill and its placement in separate --settings.`,
    )
  }
  return {
    type: 'set-fill',
    stepId: step.id,
    fill: fillOfKind(step, { ...step.fill, ...fill }),
  }
}

export function setChange(step: PipelineStep, given: Given): DocumentChange {
  const stepId = step.id
  if (given.blend !== undefined) {
    return {
      type: 'set-blend',
      stepId,
      blend: stepBlendSchema.parse(given.blend),
    }
  }
  if (isFillLayer(step) && given.settings !== undefined) {
    const fill = fillChange(step, given.settings)
    if (fill !== undefined) return fill
  }
  if (isLayerStep(step)) {
    if (given.source !== undefined) {
      return { type: 'set-image', stepId, sourceId: given.source }
    }
    return {
      type: 'set-layer',
      stepId,
      settings: layerSettingsSchema.parse(
        requireGiven(
          given.settings,
          '--settings, --source or --clear-source',
          `an ${layerKind(step).title.toLowerCase()}`,
        ),
      ),
    }
  }
  if (isContainerStep(step)) {
    if (given.embeddedDocument !== undefined) {
      return {
        type: 'set-embedded',
        stepId,
        embedded: given.embeddedDocument === 'on',
      }
    }
    if (
      given.settings !== undefined &&
      step.kind === PipelineStepKind.EmbeddedDocument
    ) {
      return {
        type: 'set-layer',
        stepId,
        settings: layerSettingsSchema.parse(given.settings),
      }
    }
    throw new ValidationError(
      step.kind === PipelineStepKind.Group
        ? 'Give --embedded-document for a group. Rename it, switch it on or off, or change the steps in it for anything else.'
        : 'Give --embedded-document or --settings for an embedded document layer. Rename it, switch it on or off, or change the steps in it for anything else.',
    )
  }
  switch (step.kind) {
    case PipelineStepKind.Lut:
      throw new ValidationError(
        'Give --lut, --no-lut, --lut-input or --blend for a LUT step.',
      )
    case PipelineStepKind.Sharp:
      return {
        type: 'set-options',
        stepId,
        options: requireGiven(given.options, '--options', 'a Sharp step'),
      }
    case PipelineStepKind.Ai: {
      const settings = requireGiven(given.settings, '--settings', 'an AI step')
      const content = aiToolSchema({}).parse({ tool: step.tool, settings })
      return { type: 'set-settings', stepId, ...content }
    }
    case PipelineStepKind.MaskLayer:
      throw new ValidationError('Give --mask for a mask layer.')
    case PipelineStepKind.PortraitFocus: {
      const settings = requireGiven(
        given.settings,
        '--settings',
        'a Portrait focus step',
      )
      return {
        type: 'set-portrait-focus',
        stepId,
        settings: PortraitFocusSettingsSchema.parse({
          ...step.settings,
          ...settings,
        }),
      }
    }
  }
}

/** The change that puts the steps named in `stepIds`, separated by commas, in a new group. */
export function groupChange(
  current: StepHolder,
  stepIds: string,
  name: string | undefined,
): DocumentChange {
  const members: GroupMember[] = []
  for (const stepId of stepIds.split(',')) {
    const step = requireStep(current, stepId)
    if (!isGroupMember(step)) {
      throw new ValidationError(
        'A group cannot hold an embedded document layer.',
      )
    }
    members.push(step)
  }
  return {
    type: 'group-steps',
    group: createGroupStep(members, name === '' ? undefined : name),
  }
}

export const documentStepGroupCommand = defineAppCommand({
  name: 'document step group',
  summary: 'Put steps together in a group',
  synopsis: '<documentId> <stepIds> [--name <name>] [--preview <path>]',
  help: `Groups the steps, <stepIds> being their ids separated by commas. They must be next to each other in one list (the top level, a group or an embedded document layer) and are
kept in their order; the group goes where they were. A group holds steps and
other groups like the pipeline does, has its own switch (off turns every step in
it off) and can be named; it cannot hold an embedded document layer. Grouping
does not change the picture. Prints the document; the group's id is the step
that holds the others. It can be undone.

Options:
  --name <name>        Name the group
${PREVIEW_HELP}`,
  shape: {
    documentId: id,
    stepIds: id,
    name: z.string().optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepIds'],
  flags: { ...PREVIEW_FLAGS, name: { type: 'string' } },
  run: (context) =>
    change(context, (current) =>
      groupChange(current, context.options.stepIds, context.options.name),
    ),
})

export const documentStepUngroupCommand = defineAppCommand({
  name: 'document step ungroup',
  summary: 'Take the steps out of a group or an embedded document layer',
  synopsis: '<documentId> <groupId> [--preview <path>]',
  help: `Removes the group or embedded document layer and leaves its steps where it
was, in the same order. Each keeps its own switch. Taking the steps out of an
embedded document layer puts them in the picture around it, which can change
the picture; it is refused where that would put an embedded document layer
inside a group. It can be undone.

Options:
${PREVIEW_HELP}`,
  shape: { documentId: id, groupId: id, ...PREVIEW_SHAPE },
  positionals: ['documentId', 'groupId'],
  flags: PREVIEW_FLAGS,
  run: (context) =>
    change(context, () => ({
      type: 'ungroup',
      stepId: context.options.groupId,
    })),
})

export const documentStepRenameCommand = defineAppCommand({
  name: 'document step rename',
  summary: 'Give a step a name, or take its name away',
  synopsis: '<documentId> <stepId> [<name>] [--preview <path>]',
  help: `Names the step in the sidebar. Leave <name> out (or give an empty one) to go back to the tool's own name.

Options:
${PREVIEW_HELP}`,
  shape: {
    documentId: id,
    stepId: id,
    name: z.string().optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId', 'name'],
  flags: PREVIEW_FLAGS,
  run: (context) =>
    change(context, () => ({
      type: 'rename-step',
      stepId: context.options.stepId,
      name: context.options.name ?? '',
    })),
})

function enabling(name: string, enabled: boolean) {
  const verb = enabled ? 'Switch on' : 'Switch off'
  return defineAppCommand({
    name,
    summary: `${verb} a step`,
    synopsis: '<documentId> <stepId> [--preview <path>]',
    help: `${verb} a step. A step that is off stays in the pipeline but is not applied.

Options:
${PREVIEW_HELP}`,
    shape: { documentId: id, stepId: id, ...PREVIEW_SHAPE },
    positionals: ['documentId', 'stepId'],
    flags: PREVIEW_FLAGS,
    run: (context) =>
      change(context, () => ({
        type: 'set-enabled',
        stepId: context.options.stepId,
        enabled,
      })),
  })
}

export const documentStepEnableCommand = enabling('document step enable', true)
export const documentStepDisableCommand = enabling(
  'document step disable',
  false,
)

export const documentStepRunCommand = defineAppCommand({
  name: 'document step run',
  summary: 'Run the AI steps of a document that have no result yet',
  synopsis: '<documentId> [<stepId>]',
  help: `Runs AI steps as the website's Run button does, one at a time and in order,
because each works on the picture the steps before it made. A resize whose
position is "subject" runs too: U²-Net works out the subject of the picture
before it (Smart crop). Give <stepId> to run only that step; it must be the
first one waiting. Prints the steps that were run. The AI steps of a document
must have results before it can be exported.`,
  shape: { documentId: id, stepId: id.optional() },
  positionals: ['documentId', 'stepId'],
  run: ({ app, actor, options }) =>
    withWorkers(app, () =>
      runAiSteps(app, actor, options.documentId, options.stepId),
    ),
})
