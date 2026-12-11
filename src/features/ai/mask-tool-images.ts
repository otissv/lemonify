import { AiToolId } from '@/features/ai/ai-tools'
import { CLICK_SELECT_IMAGE } from '@/features/ai/click-select'
import { REMOVE_BACKGROUND_IMAGE } from '@/features/ai/remove-background'

/** The AI tools whose output is a matte for a layer's mask (AI tools decision 5). */
export type AiMaskToolId = AiToolId.RemoveBackground | AiToolId.ClickSelect

/** The AI tools whose output is a matte for a layer's mask, in a list. */
export const AI_MASK_TOOLS: ReadonlyArray<AiMaskToolId> = [
  AiToolId.RemoveBackground,
  AiToolId.ClickSelect,
]

/** The AI mask tool whose mattes are saved under `fileName`, if any. */
export function maskToolOfImage(fileName: string): AiMaskToolId | undefined {
  return AI_MASK_TOOLS.find((tool) => MASK_TOOL_IMAGES[tool] === fileName)
}

/** The name each AI mask tool's mattes are saved to the library under. */
export const MASK_TOOL_IMAGES: Readonly<Record<AiMaskToolId, string>> = {
  [AiToolId.RemoveBackground]: REMOVE_BACKGROUND_IMAGE,
  [AiToolId.ClickSelect]: CLICK_SELECT_IMAGE,
}
