import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'

/** Where the AI tools that can run in the browser run by default (AI tools decision 7). */
export enum AiRunPlace {
  Server = 'server',
  Browser = 'browser',
}

/** A tool's own switch, which overrides the global one unless it says to use it. */
export enum ToolRunChoice {
  Global = 'global',
  Server = 'server',
  Browser = 'browser',
}

/** The tools whose models onnxruntime-web runs in the browser (decision 4); Upscale's ncnn models run only on the server. */
export const BROWSER_AI_TOOLS: ReadonlyArray<AiToolId> = [
  AiToolId.Denoise,
  AiToolId.FaceRestore,
  AiToolId.Colourise,
  AiToolId.Deblur,
  AiToolId.LowLight,
  AiToolId.RemoveBackground,
  AiToolId.DepthMap,
  AiToolId.SkySelection,
  AiToolId.FaceSelection,
  AiToolId.Saliency,
  AiToolId.PortraitFocus,
  AiToolId.ClickSelect,
  AiToolId.ObjectRemoval,
]

export type ToolRunChoices = Partial<Record<AiToolId, ToolRunChoice>>

/** Why the Browser switch is greyed out where WebGPU is missing. */
export const NO_WEBGPU =
  'This browser has no WebGPU, so the AI tools run on the server. Chrome, Edge and Safari 26 have it.'

/** Whether `tool` runs in the browser, from the global switch and the tool's own. */
export function runsInBrowser(
  tool: AiToolId,
  global: AiRunPlace,
  choices: ToolRunChoices,
): boolean {
  if (!BROWSER_AI_TOOLS.includes(tool)) return false
  const own = choices[tool] ?? ToolRunChoice.Global
  if (own === ToolRunChoice.Global) return global === AiRunPlace.Browser
  return own === ToolRunChoice.Browser
}

const placeSchema = z.enum(AiRunPlace)
const choiceSchema = z.enum(ToolRunChoice)

/** The global switch as stored in this browser, or Server when it is missing or not valid. */
export function storedRunPlace(stored: unknown): AiRunPlace {
  const parsed = placeSchema.safeParse(stored)
  return parsed.success ? parsed.data : AiRunPlace.Server
}

/** The tools' switches as stored in this browser, keeping only valid choices for tools that can run there. */
export function storedRunChoices(stored: unknown): ToolRunChoices {
  if (typeof stored !== 'object' || stored === null) return {}
  const choices: ToolRunChoices = {}
  for (const tool of BROWSER_AI_TOOLS) {
    const parsed = choiceSchema.safeParse(Reflect.get(stored, tool))
    if (parsed.success) choices[tool] = parsed.data
  }
  return choices
}
