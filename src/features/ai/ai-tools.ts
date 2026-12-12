import { z } from 'zod'

import { ClickPromptSchema } from '@/features/ai/click-prompt'
import { StoredAreaSchema } from '@/features/ai/object-area'
import { UpscaleSettingsSchema } from '@/features/upscale/upscale-settings'
import type { UpscaleCatalogue } from '@/features/upscale/upscale-settings'

/** The ids of the AI tools a Step can run. Adding a tool adds an id, a settings schema and a row in `AI_TOOLS`. */
export enum AiToolId {
  Upscale = 'upscale',
  Denoise = 'denoise',
  RemoveBackground = 'remove-background',
  ClickSelect = 'click-select',
  ObjectRemoval = 'object-removal',
  DepthMap = 'depth-map',
  SkySelection = 'sky-selection',
  PortraitFocus = 'portrait-focus',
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
}

export interface AiToolSummary {
  id: AiToolId
  label: string
  pool: WorkerPool
  output: AiOutput
}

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
  [AiToolId.PortraitFocus]: {
    id: AiToolId.PortraitFocus,
    label: 'Portrait focus',
    pool: WorkerPool.Gpu,
    output: AiOutput.Step,
  },
}

export const AI_TOOL_IDS: ReadonlyArray<AiToolId> = Object.values(AiToolId)

/** The tools an AI step runs: those whose output is a picture. A mask tool adds to a layer's mask instead. */
export type AiStepToolId = AiToolId.Upscale | AiToolId.Denoise

export function isAiStepTool(tool: AiToolId): tool is AiStepToolId {
  return AI_TOOLS[tool].output === AiOutput.Image
}

export const AI_STEP_KIND = 'ai'

/** Denoise's settings: only the model, from the denoising catalogue (AI tools decisions 35 and 39). */
export const DenoiseSettingsSchema = z.strictObject({
  model: z.string().min(1),
})
export type DenoiseSettings = z.output<typeof DenoiseSettingsSchema>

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
  ])
}

/** An AI Step or node: `kind: 'ai'` plus a tool and its settings, plus whatever `shape` adds (an id, a position, whether it is on). */
export function aiStepSchema<Shape extends z.ZodRawShape>(shape: Shape) {
  return aiToolSchema({ ...shape, kind: z.literal(AI_STEP_KIND) })
}

/** The settings of any AI step's tool. */
export type AiSettings = z.output<ReturnType<typeof aiStepSchema>>['settings']

/** The settings of a mask tool on the ONNX engine, Remove background, Depth map or Sky selection: the model, from the ONNX catalogue (AI tools decisions 1, 21 and 31). */
export const OnnxMaskSettingsSchema = z.strictObject({
  model: z.string().min(1),
})
export type OnnxMaskSettings = z.output<typeof OnnxMaskSettingsSchema>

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

/** One model Denoise offers. */
export interface DenoiseModelSummary {
  name: string
  description: string
}

/** Denoise's models and which one a new step starts with. */
export interface DenoiseCatalogue {
  tool: AiToolId.Denoise
  defaultModel: string
  models: ReadonlyArray<DenoiseModelSummary>
}

/** The models an AI step's tool offers and which one a new step starts with, named by the tool so each tool's own kind of model can be told apart. Upscale's models say which scales and noise levels they support. */
export type AiCatalogue =
  | ({ tool: AiToolId.Upscale } & UpscaleCatalogue)
  | DenoiseCatalogue
