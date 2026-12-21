import { z } from 'zod'

import { AiToolId } from '../../../src/features/ai/ai-tools.ts'
import type { DocumentView } from '../../../src/features/documents/document.ts'
import { DEFAULT_PORTRAIT_FOCUS_SETTINGS } from '../../../src/features/portrait-focus/portrait-focus.ts'
import type { PortraitFocusSettings } from '../../../src/features/portrait-focus/portrait-focus.ts'
import {
  OnnxRunsOn,
  defaultOnnxModel,
} from '../../../src/lib/ai/onnx-catalogue.ts'
import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import { JobFailedError, ValidationError } from '../../../src/server/errors.ts'
import {
  PipelineStepKind,
  findStep,
} from '../../../src/features/pipeline/pipeline.ts'
import type { PortraitFocusStep } from '../../../src/features/pipeline/pipeline.ts'
import { JobKind, JobState } from '../../../src/server/jobs/job-types.ts'
import type { App } from '../../../src/server/composition.ts'
import type { Actor } from '../../../src/server/domain/actor.ts'
import { defineAppCommand } from '../app-command.ts'
import { withWorkers } from '../job-workers.ts'
import {
  PREVIEW_FLAGS,
  PREVIEW_HELP,
  PREVIEW_SHAPE,
  withPreview,
} from '../preview-flag.ts'
import { waitForJob } from '../wait-for-job.ts'

const FAILED = 'The depth was not worked out.'
const NUMBER = String.raw`\d+(?:\.\d+)?`
const POINT = new RegExp(`^(${NUMBER}),(${NUMBER})$`)
const DEFAULT_MODEL = defaultOnnxModel(
  AiToolId.DepthMap,
  OnnxRunsOn.Server,
).name

/** A point of the canvas to focus on, from --focus-at x,y in canvas pixels. */
export function focusPointFromFlag(
  text: string | undefined,
): { x: number; y: number } | undefined {
  if (text === undefined) return undefined
  const match = POINT.exec(text)
  if (match === null)
    throw new ImageOptionsError([
      `"${text}" is not a point: give it as x,y in canvas pixels.`,
    ])
  return { x: Number(match[1]), y: Number(match[2]) }
}

type SettingFlags = {
  focus?: number | undefined
  strength?: number | undefined
  depthOfField?: number | undefined
}

/** The settings named by flags, leaving out those not given. */
export function settingsFromFlags(
  flags: SettingFlags,
): Partial<PortraitFocusSettings> {
  const settings: Partial<PortraitFocusSettings> = {}
  if (flags.focus !== undefined) settings.focus = flags.focus
  if (flags.strength !== undefined) settings.strength = flags.strength
  if (flags.depthOfField !== undefined)
    settings.depthOfField = flags.depthOfField
  return settings
}

/** The focus as typed, or as a point to read it from; not both. */
export function focusChoice(flags: {
  focus?: number | undefined
  focusAt?: string | undefined
}): { focus?: number; point?: { x: number; y: number } } {
  const point = focusPointFromFlag(flags.focusAt)
  if (point !== undefined && flags.focus !== undefined)
    throw new ImageOptionsError(['Give --focus or --focus-at, not both.'])
  if (point !== undefined) return { point }
  return flags.focus === undefined ? {} : { focus: flags.focus }
}

const SETTING_SHAPE = {
  focus: z.coerce.number().min(0).max(1).optional(),
  focusAt: z.string().min(1).optional(),
  strength: z.coerce.number().min(0).max(100).optional(),
  depthOfField: z.coerce.number().min(0).max(1).optional(),
}

const SETTING_FLAGS = {
  focus: { type: 'string' },
  'focus-at': { type: 'string' },
  strength: { type: 'string' },
  'depth-of-field': { type: 'string' },
} as const

const SETTINGS_HELP = `  --focus <0..1>              The depth kept sharp, 0 farthest to 1 nearest (default ${DEFAULT_PORTRAIT_FOCUS_SETTINGS.focus})
  --focus-at x,y              Focus on the depth at this point of the canvas, in canvas pixels
  --strength <0..100>         Blur strength farthest from the focus (default ${DEFAULT_PORTRAIT_FOCUS_SETTINGS.strength})
  --depth-of-field <0..1>     The width of the sharp band around the focus (default ${DEFAULT_PORTRAIT_FOCUS_SETTINGS.depthOfField})`

/** Works the step's depth out on the server's GPU and waits for it. */
async function workOutDepth(
  app: App,
  actor: Actor,
  request: { documentId: string; stepId: string; model?: string | undefined },
): Promise<DocumentView> {
  const done = await withWorkers(app, async () => {
    const queued = await app.portraitFocus.queueDepth(actor, request)
    return waitForJob(app, actor, queued.id)
  })
  if (
    done.state !== JobState.Done ||
    done.result?.kind !== JobKind.PortraitDepth
  )
    throw new JobFailedError(done.error ?? FAILED)
  return app.documents.get(actor, request.documentId)
}

/** The Portrait focus step `stepId` of the document. */
function portraitFocusStep(
  document: DocumentView,
  stepId: string,
): PortraitFocusStep {
  const found = findStep(document.pipeline, stepId)
  if (found === undefined)
    throw new ValidationError('That step is not in the pipeline.')
  if (found.step.kind !== PipelineStepKind.PortraitFocus)
    throw new ValidationError('That step is not Portrait focus.')
  return found.step
}

/** Sets the focus at a point, once the depth is there. */
function focusAt(
  app: App,
  actor: Actor,
  documentId: string,
  stepId: string,
  point: { x: number; y: number } | undefined,
): Promise<DocumentView> | undefined {
  if (point === undefined) return undefined
  return app.portraitFocus.focusAt(actor, { documentId, stepId, ...point })
}

export const documentStepPortraitFocusAddCommand = defineAppCommand({
  name: 'document step portrait-focus add',
  summary: 'Blur what is far from the focus, by a depth worked out with AI',
  synopsis:
    '<documentId> [--focus <0..1> | --focus-at x,y] [--strength <0..100>] [--depth-of-field <0..1>] [--parent <id>] [--index <n>] [--model <name>] [--preview <path>]',
  help: `Adds a Portrait focus step, as the AI menu does on the website (AI tools
decisions 25 to 30). It blurs the picture before it more the farther each pixel
is from the focus, as a fake shallow depth of field. The depth is worked out
once now, from the picture before the step, with the Depth map model (Depth
Anything V2 Small) on the server's GPU; it is kept with the document, not in
your library (decision 40), so previews and exports never run the model again. When the picture before the step changes later, the step says its
depth is out of date and keeps blurring with the old one stretched to fit;
'document step portrait-focus depth' works it out again. Portrait focus is not
offered in workflows. Adding the step and saving its depth are two changes;
'document undo' takes them back one at a time. The step goes at the end of the
pipeline unless --parent or --index says where.

Options:
${SETTINGS_HELP}
  --parent <id>               The group or embedded document layer to add it to
  --index <n>                 Its place among the steps there (default: last)
  --model <name>              The Depth map model (default and only: ${DEFAULT_MODEL})
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    ...SETTING_SHAPE,
    parent: z.string().min(1).optional(),
    index: z.coerce.number().int().nonnegative().optional(),
    model: z.string().min(1).optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId'],
  flags: {
    ...SETTING_FLAGS,
    parent: { type: 'string' },
    index: { type: 'string' },
    model: { type: 'string' },
    ...PREVIEW_FLAGS,
  },
  async run(context) {
    const { options } = context
    const choice = focusChoice(options)
    const settings = settingsFromFlags({ ...options, focus: choice.focus })
    return withPreview(context, async () => {
      const { app, actor } = context
      const { documentId } = options
      const { stepId } = await app.portraitFocus.add(actor, {
        documentId,
        parentId: options.parent,
        index: options.index,
        settings,
      })
      const request = { documentId, stepId, model: options.model }
      const withDepth = await workOutDepth(app, actor, request)
      const document =
        (await focusAt(app, actor, documentId, stepId, choice.point)) ??
        withDepth
      return { document, stepId }
    })
  },
})

export const documentStepPortraitFocusSetCommand = defineAppCommand({
  name: 'document step portrait-focus set',
  summary:
    "Change a Portrait focus step's focus, blur strength or depth of field",
  synopsis:
    '<documentId> <stepId> [--focus <0..1> | --focus-at x,y] [--strength <0..100>] [--depth-of-field <0..1>] [--preview <path>]',
  help: `Changes the settings of a Portrait focus step, as its options and a click on
the canvas do on the website (AI tools decision 27), as one change 'document
undo' takes back. Settings not given stay as they are. --focus-at reads the
focus from the step's depth at a point of the canvas, as clicking it does.

Options:
${SETTINGS_HELP}
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    ...SETTING_SHAPE,
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: { ...SETTING_FLAGS, ...PREVIEW_FLAGS },
  async run(context) {
    const { options } = context
    const choice = focusChoice(options)
    const settings = settingsFromFlags({ ...options, focus: choice.focus })
    if (choice.point === undefined && Object.keys(settings).length === 0)
      throw new ImageOptionsError([
        'Give --focus, --focus-at, --strength or --depth-of-field.',
      ])
    return withPreview(context, async () => {
      const { app, actor } = context
      const { documentId, stepId } = options
      let document = await app.documents.get(actor, documentId)
      if (Object.keys(settings).length > 0) {
        const step = portraitFocusStep(document, stepId)
        document = await app.documents.change(
          actor,
          documentId,
          document.revision,
          {
            type: 'set-portrait-focus',
            stepId,
            settings: { ...step.settings, ...settings },
          },
        )
      }
      return {
        document:
          (await focusAt(app, actor, documentId, stepId, choice.point)) ??
          document,
      }
    })
  },
})

export const documentStepPortraitFocusDepthCommand = defineAppCommand({
  name: 'document step portrait-focus depth',
  summary: "Work a Portrait focus step's depth out again",
  synopsis: '<documentId> <stepId> [--model <name>] [--preview <path>]',
  help: `Works the depth of a Portrait focus step out again from the picture before
it as it is now, with the Depth map model on the server's GPU, as Work out
again does on the website when the depth is out of date (AI tools decision
30). The new depth is kept with the document, not in your library, as one
change 'document undo' takes back; the old one is kept while undo can still
bring it back.

Options:
  --model <name>              The Depth map model (default and only: ${DEFAULT_MODEL})
${PREVIEW_HELP}`,
  shape: {
    documentId: z.string().min(1),
    stepId: z.string().min(1),
    model: z.string().min(1).optional(),
    ...PREVIEW_SHAPE,
  },
  positionals: ['documentId', 'stepId'],
  flags: { model: { type: 'string' }, ...PREVIEW_FLAGS },
  async run(context) {
    const { options } = context
    return withPreview(context, async () => {
      const { app, actor } = context
      return {
        document: await workOutDepth(app, actor, {
          documentId: options.documentId,
          stepId: options.stepId,
          model: options.model,
        }),
      }
    })
  },
})
