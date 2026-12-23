import { z } from 'zod'

import { ClickPromptSchema } from '@/features/ai/click-prompt'
import { StoredAreaSchema } from '@/features/ai/object-area'
import {
  UpscaleSettingsSchema,
  upscaleCatalogueSchema,
} from '@/features/upscale/upscale-settings'

/** The ids of the AI tools a Step can run. Adding a tool adds an id, a settings schema and a row in `AI_TOOLS`. */
export enum AiToolId {
  Upscale = 'upscale',
  Denoise = 'denoise',
  FaceRestore = 'face-restore',
  RemoveBackground = 'remove-background',
  ClickSelect = 'click-select',
  ObjectRemoval = 'object-removal',
  DepthMap = 'depth-map',
  SkySelection = 'sky-selection',
  PersonSelection = 'person-selection',
  FaceSelection = 'face-selection',
  PortraitFocus = 'portrait-focus',
  Saliency = 'saliency',
  Colourise = 'colourise',
  Deblur = 'deblur',
  LowLight = 'low-light',
}

export enum WorkerPool {
  Cpu = 'cpu',
  Gpu = 'gpu',
}

/** What a tool's output is: a finished picture, which an AI step shows, a mask, which a tool adds to a layer's mask (AI tools decision 5), or a new pixel layer above the one it worked on (decision 19). */
export enum AiOutput {
  Image = 'image',
  Mask = 'mask',
  Layer = 'layer',
  /** A step of its own kind that draws from what the model gave once, kept in the step (decision 25). */
  Step = 'step',
  /** What another step reads when it draws, kept as AI step results are, under the key of the picture before that step: the matte a Subject (AI) resize crops by (decision 59). */
  StepInput = 'step-input',
}

export const aiToolSummarySchema = z.object({
  id: z.enum(AiToolId),
  label: z.string(),
  pool: z.enum(WorkerPool),
  output: z.enum(AiOutput),
})
export type AiToolSummary = z.infer<typeof aiToolSummarySchema>

/** What the client and the server both know about each AI tool; the engine and batching live in the server's registry. */
export const AI_TOOLS: Readonly<Record<AiToolId, AiToolSummary>> = {
  [AiToolId.Upscale]: {
    id: AiToolId.Upscale,
    label: 'Upscale',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
  [AiToolId.Denoise]: {
    id: AiToolId.Denoise,
    label: 'Denoise',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
  [AiToolId.FaceRestore]: {
    id: AiToolId.FaceRestore,
    label: 'Face restoration',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
  [AiToolId.RemoveBackground]: {
    id: AiToolId.RemoveBackground,
    label: 'Remove background',
    pool: WorkerPool.Gpu,
    output: AiOutput.Mask,
  },
  [AiToolId.ClickSelect]: {
    id: AiToolId.ClickSelect,
    label: 'Click to select',
    pool: WorkerPool.Gpu,
    output: AiOutput.Mask,
  },
  [AiToolId.ObjectRemoval]: {
    id: AiToolId.ObjectRemoval,
    label: 'Object removal',
    pool: WorkerPool.Gpu,
    output: AiOutput.Layer,
  },
  [AiToolId.DepthMap]: {
    id: AiToolId.DepthMap,
    label: 'Depth map',
    pool: WorkerPool.Gpu,
    output: AiOutput.Mask,
  },
  [AiToolId.SkySelection]: {
    id: AiToolId.SkySelection,
    label: 'Sky selection',
    pool: WorkerPool.Gpu,
    output: AiOutput.Mask,
  },
  [AiToolId.PersonSelection]: {
    id: AiToolId.PersonSelection,
    label: 'Person selection',
    pool: WorkerPool.Gpu,
    output: AiOutput.Mask,
  },
  [AiToolId.FaceSelection]: {
    id: AiToolId.FaceSelection,
    label: 'Face selection',
    pool: WorkerPool.Gpu,
    output: AiOutput.Mask,
  },
  [AiToolId.PortraitFocus]: {
    id: AiToolId.PortraitFocus,
    label: 'Portrait focus',
    pool: WorkerPool.Gpu,
    output: AiOutput.Step,
  },
  [AiToolId.Saliency]: {
    id: AiToolId.Saliency,
    label: 'Smart crop',
    pool: WorkerPool.Gpu,
    output: AiOutput.StepInput,
  },
  [AiToolId.Colourise]: {
    id: AiToolId.Colourise,
    label: 'Colourise',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
  [AiToolId.Deblur]: {
    id: AiToolId.Deblur,
    label: 'Deblur',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
  [AiToolId.LowLight]: {
    id: AiToolId.LowLight,
    label: 'Low-light enhance',
    pool: WorkerPool.Gpu,
    output: AiOutput.Image,
  },
}

export const AI_TOOL_IDS: ReadonlyArray<AiToolId> = Object.values(AiToolId)

/** The tools an AI step runs: those whose output is a picture. A mask tool adds to a layer's mask instead. */
export type AiStepToolId =
  | AiToolId.Upscale
  | AiToolId.Denoise
  | AiToolId.FaceRestore
  | AiToolId.Colourise
  | AiToolId.Deblur
  | AiToolId.LowLight

export function isAiStepTool(tool: AiToolId): tool is AiStepToolId {
  return AI_TOOLS[tool].output === AiOutput.Image
}

export const AI_STEP_KIND = 'ai'

/** Denoise's settings: only the model, from the denoising catalogue (AI tools decisions 35 and 39). */
export const DenoiseSettingsSchema = z.strictObject({
  model: z.string().min(1),
})
export type DenoiseSettings = z.output<typeof DenoiseSettingsSchema>

/** How much of the restored face shows over the original, in per cent (AI tools decision 45). */
export const FACE_RESTORE_STRENGTH = { min: 0, max: 100, start: 100 } as const

/** Face restoration's settings: the model, from the face restoration catalogue, and Strength (AI tools decisions 41 and 45). */
export const FaceRestoreSettingsSchema = z.strictObject({
  model: z.string().min(1),
  strength: z
    .number()
    .int()
    .min(FACE_RESTORE_STRENGTH.min)
    .max(FACE_RESTORE_STRENGTH.max),
})
export type FaceRestoreSettings = z.output<typeof FaceRestoreSettingsSchema>

/** How much of the model's colour shows, in per cent; the rest is grey of the same lightness (AI tools decision 64). */
export const COLOURISE_STRENGTH = { min: 0, max: 100, start: 100 } as const

/** Colourise's settings: the model, from the colourising catalogue, and Strength (AI tools decisions 60 and 64). Strength is drawn over the kept result, so changing it runs nothing again. */
export const ColouriseSettingsSchema = z.strictObject({
  model: z.string().min(1),
  strength: z
    .number()
    .int()
    .min(COLOURISE_STRENGTH.min)
    .max(COLOURISE_STRENGTH.max),
})
export type ColouriseSettings = z.output<typeof ColouriseSettingsSchema>

/** The kinds of blur Deblur takes away, each with its own model (AI tools decisions 65 and 66). */
export enum DeblurBlur {
  Motion = 'motion',
  Focus = 'focus',
}

/** What each kind of blur is called in the settings. */
export const DEBLUR_BLUR_LABELS: Readonly<Record<DeblurBlur, string>> = {
  [DeblurBlur.Motion]: 'Motion',
  [DeblurBlur.Focus]: 'Focus',
}

/** How much of the sharpened picture shows over the picture before the step, in per cent (AI tools decision 70). */
export const DEBLUR_STRENGTH = { min: 0, max: 100, start: 100 } as const

/** Deblur's settings: the kind of blur, which chooses the model, and Strength (AI tools decisions 66 and 70). Strength is drawn over the kept result, so changing it runs nothing again; changing the blur does. */
export const DeblurSettingsSchema = z.strictObject({
  blur: z.enum(DeblurBlur),
  strength: z.number().int().min(DEBLUR_STRENGTH.min).max(DEBLUR_STRENGTH.max),
})
export type DeblurSettings = z.output<typeof DeblurSettingsSchema>

/** How much of the brightened picture shows over the picture before the step, in per cent (AI tools decision 75). */
export const LOW_LIGHT_STRENGTH = { min: 0, max: 100, start: 100 } as const

/** Low-light enhance's settings: the model, from the low-light catalogue, and Strength (AI tools decisions 71, 75 and 76). Strength is drawn over the kept result, so changing it runs nothing again. */
export const LowLightSettingsSchema = z.strictObject({
  model: z.string().min(1),
  strength: z
    .number()
    .int()
    .min(LOW_LIGHT_STRENGTH.min)
    .max(LOW_LIGHT_STRENGTH.max),
})
export type LowLightSettings = z.output<typeof LowLightSettingsSchema>

/**
 * `tool` and that tool's settings, plus whatever `shape` adds. The union is
 * keyed by `tool`, so each tool's settings are checked by its own schema;
 * adding a tool adds one member here.
 */
export function aiToolSchema<Shape extends z.ZodRawShape>(shape: Shape) {
  return z.discriminatedUnion('tool', [
    z.strictObject({
      ...shape,
      tool: z.literal(AiToolId.Upscale),
      settings: UpscaleSettingsSchema,
    }),
    z.strictObject({
      ...shape,
      tool: z.literal(AiToolId.Denoise),
      settings: DenoiseSettingsSchema,
    }),
    z.strictObject({
      ...shape,
      tool: z.literal(AiToolId.FaceRestore),
      settings: FaceRestoreSettingsSchema,
    }),
    z.strictObject({
      ...shape,
      tool: z.literal(AiToolId.Colourise),
      settings: ColouriseSettingsSchema,
    }),
    z.strictObject({
      ...shape,
      tool: z.literal(AiToolId.Deblur),
      settings: DeblurSettingsSchema,
    }),
    z.strictObject({
      ...shape,
      tool: z.literal(AiToolId.LowLight),
      settings: LowLightSettingsSchema,
    }),
  ])
}

/** An AI Step or node: `kind: 'ai'` plus a tool and its settings, plus whatever `shape` adds (an id, a position, whether it is on). */
export function aiStepSchema<Shape extends z.ZodRawShape>(shape: Shape) {
  return aiToolSchema({ ...shape, kind: z.literal(AI_STEP_KIND) })
}

/** The settings of any AI step's tool. */
export type AiSettings = z.output<ReturnType<typeof aiStepSchema>>['settings']

/** The settings of a mask tool on the ONNX engine, Remove background, Depth map, Sky selection or Person selection: the model, from the ONNX catalogue (AI tools decisions 1, 21, 31 and 46). */
export const OnnxMaskSettingsSchema = z.strictObject({
  model: z.string().min(1),
})
export type OnnxMaskSettings = z.output<typeof OnnxMaskSettingsSchema>

/**
 * What the AI runs for a step that waits on it: an AI step's tool and
 * settings, or Saliency's U²-Net for a Subject (AI) resize, whose matte the
 * resize crops by (AI tools decisions 55, 56 and 59). The planner, the GPU
 * worker, the browser and workflow runs run any of them the same way.
 */
export const AiWorkSchema = z.discriminatedUnion('tool', [
  ...aiToolSchema({}).options,
  z.strictObject({
    tool: z.literal(AiToolId.Saliency),
    settings: OnnxMaskSettingsSchema,
  }),
])
export type AiWork = z.output<typeof AiWorkSchema>

/** Just the tool and settings of an AI step or of other AI work, without the step's id, name or mask. */
export function aiWorkOf(content: AiWork): AiWork {
  switch (content.tool) {
    case AiToolId.Upscale:
      return { tool: content.tool, settings: content.settings }
    case AiToolId.Denoise:
      return { tool: content.tool, settings: content.settings }
    case AiToolId.FaceRestore:
      return { tool: content.tool, settings: content.settings }
    case AiToolId.Colourise:
      return { tool: content.tool, settings: content.settings }
    case AiToolId.Deblur:
      return { tool: content.tool, settings: content.settings }
    case AiToolId.LowLight:
      return { tool: content.tool, settings: content.settings }
    case AiToolId.Saliency:
      return { tool: content.tool, settings: content.settings }
  }
}

/** Click to select's settings: the model, from the ONNX catalogue's segmentation models (AI tools decision 12), and what to select (decision 15). */
export const ClickSelectSettingsSchema = z.strictObject({
  model: z.string().min(1),
  prompt: ClickPromptSchema,
})
export type ClickSelectSettings = z.output<typeof ClickSelectSettingsSchema>

/** Object removal's settings: the model, from the inpainting catalogue (AI tools decision 16), and the area to fill, as greys of the layer's own pixels (decision 18). */
export const ObjectRemovalSettingsSchema = z.strictObject({
  model: z.string().min(1),
  area: StoredAreaSchema,
})
export type ObjectRemovalSettings = z.output<typeof ObjectRemovalSettingsSchema>

/** The settings any AI tool runs with: an AI step's, a mask tool's or a layer tool's. */
export type AiToolSettings =
  | AiSettings
  | OnnxMaskSettings
  | ClickSelectSettings
  | ObjectRemovalSettings

/** The tool and settings of an AI step or node, as one value so the two always match. */
export type AiContent<Step extends { tool: unknown; settings: unknown }> =
  Step extends unknown ? Pick<Step, 'tool' | 'settings'> : never

const namedModelSchema = z.object({ name: z.string(), description: z.string() })

/** One model Denoise or Face restoration offers. */
export type NamedModelSummary = z.infer<typeof namedModelSchema>

function namedModelsSchema<TTool extends AiToolId>(tool: TTool) {
  return z.object({
    tool: z.literal(tool),
    defaultModel: z.string(),
    models: z.array(namedModelSchema).readonly(),
  })
}

const denoiseCatalogueSchema = namedModelsSchema(AiToolId.Denoise)
const faceRestoreCatalogueSchema = namedModelsSchema(AiToolId.FaceRestore)
const colouriseCatalogueSchema = namedModelsSchema(AiToolId.Colourise)
const lowLightCatalogueSchema = namedModelsSchema(AiToolId.LowLight)

/** Denoise's models and which one a new step starts with. */
export type DenoiseCatalogue = z.infer<typeof denoiseCatalogueSchema>
/** Face restoration's models and which one a new step starts with. */
export type FaceRestoreCatalogue = z.infer<typeof faceRestoreCatalogueSchema>
/** Colourise's models and which one a new step starts with. */
export type ColouriseCatalogue = z.infer<typeof colouriseCatalogueSchema>
/** Low-light enhance's models and which one a new step starts with. */
export type LowLightCatalogue = z.infer<typeof lowLightCatalogueSchema>

/** One model Deblur offers: the kind of blur it takes away. */
const deblurModelSchema = namedModelSchema.extend({ blur: z.enum(DeblurBlur) })
export type DeblurModelSummary = z.infer<typeof deblurModelSchema>

/** Deblur's models, one for each kind of blur, and the blur a new step starts with (AI tools decisions 65 and 66). */
const deblurCatalogueSchema = z.object({
  tool: z.literal(AiToolId.Deblur),
  defaultBlur: z.enum(DeblurBlur),
  models: z.array(deblurModelSchema).readonly(),
})
export type DeblurCatalogue = z.infer<typeof deblurCatalogueSchema>

/** The models an AI step's tool offers and which one a new step starts with, named by the tool so each tool's own kind of model can be told apart. Upscale's models say which scales and noise levels they support. */
export const aiCatalogueSchema = z.discriminatedUnion('tool', [
  upscaleCatalogueSchema.extend({ tool: z.literal(AiToolId.Upscale) }),
  denoiseCatalogueSchema,
  faceRestoreCatalogueSchema,
  colouriseCatalogueSchema,
  deblurCatalogueSchema,
  lowLightCatalogueSchema,
])
export type AiCatalogue = z.infer<typeof aiCatalogueSchema>

/** An AI tool the server can run, with the models it offers when it is one that adds a step. */
export const aiToolOfferSchema = z.object({
  tool: aiToolSummarySchema,
  catalogue: aiCatalogueSchema.nullable(),
})
export type AiToolOffer = z.infer<typeof aiToolOfferSchema>
