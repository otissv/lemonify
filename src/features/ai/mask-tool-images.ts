import { AiToolId } from '@/features/ai/ai-tools'
import { CLICK_SELECT_IMAGE } from '@/features/ai/click-select'
import {
  DEPTH_MAP_IMAGE,
  REMOVE_BACKGROUND_IMAGE,
  PERSON_SELECTION_IMAGE,
  FACE_SELECTION_IMAGE,
  SKY_SELECTION_IMAGE,
} from '@/features/ai/onnx-mask'

/** The AI tools whose output is a matte for a layer's mask (AI tools decision 5). */
export type AiMaskToolId =
  | AiToolId.RemoveBackground
  | AiToolId.ClickSelect
  | AiToolId.DepthMap
  | AiToolId.SkySelection
  | AiToolId.PersonSelection
  | AiToolId.FaceSelection

/** The AI tools whose output is a matte for a layer's mask, in a list. */
export const AI_MASK_TOOLS: ReadonlyArray<AiMaskToolId> = [
  AiToolId.RemoveBackground,
  AiToolId.ClickSelect,
  AiToolId.DepthMap,
  AiToolId.SkySelection,
  AiToolId.PersonSelection,
  AiToolId.FaceSelection,
]

/** The AI mask tool whose mattes are saved under `fileName`, if any. */
export function maskToolOfImage(fileName: string): AiMaskToolId | undefined {
  return AI_MASK_TOOLS.find((tool) => MASK_TOOL_IMAGES[tool] === fileName)
}

/** The name each AI mask tool's mattes are saved to the library under. */
export const MASK_TOOL_IMAGES: Readonly<Record<AiMaskToolId, string>> = {
  [AiToolId.RemoveBackground]: REMOVE_BACKGROUND_IMAGE,
  [AiToolId.ClickSelect]: CLICK_SELECT_IMAGE,
  [AiToolId.DepthMap]: DEPTH_MAP_IMAGE,
  [AiToolId.SkySelection]: SKY_SELECTION_IMAGE,
  [AiToolId.PersonSelection]: PERSON_SELECTION_IMAGE,
  [AiToolId.FaceSelection]: FACE_SELECTION_IMAGE,
}
