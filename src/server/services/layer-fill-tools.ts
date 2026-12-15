import { AiToolId } from '@/features/ai/ai-tools'
import type {
  GenerativeFillSettings,
  ObjectRemovalSettings,
} from '@/features/ai/ai-tools'
import {
  GENERATIVE_FILL_IMAGE,
  GENERATIVE_FILL_LAYER_NAME,
  NOTHING_TO_FILL,
} from '@/features/ai/generative-fill'
import { NOTHING_TO_REMOVE } from '@/features/ai/object-area'
import {
  OBJECT_REMOVAL_IMAGE,
  OBJECT_REMOVAL_LAYER_NAME,
} from '@/features/ai/object-removal'
import type { InpaintCropSpec } from '@/lib/ai/inpaint'
import { findGenerativeFillModel } from '@/lib/ai/generative-fill-catalogue'
import { findInpaintModel } from '@/lib/ai/inpaint-catalogue'

import { AiEngineError } from '../ai/ai-engine.ts'
import type { LayerFillNames } from './layer-fills.ts'

/** A tool whose fill becomes a new pixel layer, with its settings. */
export type LayerFillRun =
  | { tool: AiToolId.ObjectRemoval; settings: ObjectRemovalSettings }
  | { tool: AiToolId.GenerativeFill; settings: GenerativeFillSettings }

/** How a layer fill tool crops, names its layer and image, and refuses an empty area. */
export interface LayerFillTool {
  crop: InpaintCropSpec
  names: LayerFillNames
  nothing: string
}

export const OBJECT_REMOVAL_FILL = {
  names: {
    layerName: OBJECT_REMOVAL_LAYER_NAME,
    imageName: OBJECT_REMOVAL_IMAGE,
  },
  nothing: NOTHING_TO_REMOVE,
} as const

export const GENERATIVE_FILL = {
  names: {
    layerName: GENERATIVE_FILL_LAYER_NAME,
    imageName: GENERATIVE_FILL_IMAGE,
  },
  nothing: NOTHING_TO_FILL,
} as const

/** The crop, names and empty-area message of the tool that filled, from its model (AI tools decisions 20 and 102). */
export function layerFillTool(run: LayerFillRun): LayerFillTool {
  if (run.tool === AiToolId.ObjectRemoval) {
    const model = findInpaintModel(run.tool, run.settings.model)
    if (model === undefined)
      throw new AiEngineError(
        `There is no inpainting model "${run.settings.model}".`,
      )
    return { ...OBJECT_REMOVAL_FILL, crop: model.input }
  }
  const model = findGenerativeFillModel(run.settings.model)
  if (model === undefined)
    throw new AiEngineError(
      `There is no generative fill model "${run.settings.model}".`,
    )
  return { ...GENERATIVE_FILL, crop: model.crop }
}
