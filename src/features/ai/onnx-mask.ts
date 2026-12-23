import { z } from 'zod'

import { AiToolId } from '@/features/ai/ai-tools'
import { PictureBase64Schema } from '@/features/ai/picture-base64'
import {
  SELECTION_MODES,
  StrengthSchema,
} from '@/features/painting/selection-modes'

/** The mask tools on the ONNX engine: one model reads a pixel layer and gives one plane, added to a step's mask (AI tools decisions 5, 23 and 52). */
export type OnnxMaskToolId =
  | AiToolId.RemoveBackground
  | AiToolId.DepthMap
  | AiToolId.SkySelection
  | AiToolId.PersonSelection
  | AiToolId.FaceSelection

export const ONNX_MASK_TOOLS = [
  AiToolId.RemoveBackground,
  AiToolId.DepthMap,
  AiToolId.SkySelection,
  AiToolId.PersonSelection,
  AiToolId.FaceSelection,
] as const satisfies ReadonlyArray<OnnxMaskToolId>

/** What each ONNX mask tool's progress says while it works. */
export const ONNX_MASK_WORKING: Readonly<Record<OnnxMaskToolId, string>> = {
  [AiToolId.RemoveBackground]: 'Removing the background',
  [AiToolId.DepthMap]: 'Working out the depth',
  [AiToolId.SkySelection]: 'Finding the sky',
  [AiToolId.PersonSelection]: 'Finding the people',
  [AiToolId.FaceSelection]: 'Finding the faces',
}

/** The name Remove background's mattes are saved to the library under. */
export const REMOVE_BACKGROUND_IMAGE = 'remove-background.png'
/** The name Depth map's depths are saved to the library under. */
export const DEPTH_MAP_IMAGE = 'depth-map.png'
/** The name Sky selection's skies are saved to the library under. */
export const SKY_SELECTION_IMAGE = 'sky-selection.png'
/** The name Person selection's people are saved to the library under. */
export const PERSON_SELECTION_IMAGE = 'person-selection.png'
/** The name Face selection's faces are saved to the library under. */
export const FACE_SELECTION_IMAGE = 'face-selection.png'

/**
 * An ONNX mask tool on a step's mask: the plane the tool's model gives for
 * pixel layer `fromId` (the step itself when it is a pixel layer) is added
 * to step `stepId`'s mask, which it is given when it has none. For Remove
 * background that is the subject's matte; for Depth map, how near each pixel
 * is, nearest white; for Sky selection, the sky, white; for Person selection, the people, white; for Face selection, an ellipse over each face, white. The original pixels stay, and the mask tools can
 * correct the result.
 */
export const OnnxMaskRequestSchema = z.strictObject({
  tool: z.enum(ONNX_MASK_TOOLS),
  documentId: z.string().min(1),
  stepId: z.string().min(1),
  fromId: z.string().min(1).optional(),
  /** A model from the ONNX catalogue for the tool; its first when left out. */
  model: z.string().min(1).optional(),
  mode: z.enum(SELECTION_MODES).default('add'),
  strength: StrengthSchema,
})
export type OnnxMaskRequest = z.input<typeof OnnxMaskRequestSchema>

/** What a browser worked out for such a request: a one-channel PNG the size of the pixel layer's own pixels. */
export const OnnxMaskMatteSchema = OnnxMaskRequestSchema.extend({
  matte: PictureBase64Schema,
})
export type OnnxMaskMatte = z.input<typeof OnnxMaskMatteSchema>
