import { HIDE_ALL, asStepMask, withAddedMaskStep } from '@/features/masks/mask'
import type { StepMask } from '@/features/masks/mask'
import { HAS_MASK_ALREADY } from '@/features/pipeline/document-change'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import type { MaskPartPlacer } from './mask-part-placer.ts'

/** The name the transparency's mask images are saved to the library under. */
const IMAGE_NAME = 'transparency.png'
const NOT_A_PIXEL_LAYER =
  'Only a pixel layer has transparency to make a mask from.'
const MISSING_STEP = 'That step is not in the pipeline.'
const RGBA_CHANNELS = 4
const ALPHA = 3

export interface TransparencyMaskServiceDeps {
  /** Reads the layer's pixels and saves the greys as a mask part. */
  placer: MaskPartPlacer
}

function alphaOf(rgba: Uint8Array): Uint8Array {
  const greys = new Uint8Array(rgba.length / RGBA_CHANNELS)
  for (let index = 0; index < greys.length; index += 1)
    greys[index] = rgba[index * RGBA_CHANNELS + ALPHA] ?? 0
  return greys
}

/**
 * A mask from transparency (masks decision 24), for the website and the
 * command line alike: a mask that shows a pixel layer as far as its own
 * pixels, image and painting, are opaque when it is made. It follows the
 * layer, and the layer's pixels are left as they are. Nothing is changed in
 * the document: the caller saves the mask with the `set-mask` change.
 */
export class TransparencyMaskService {
  readonly #deps: TransparencyMaskServiceDeps

  constructor(deps: TransparencyMaskServiceDeps) {
    this.#deps = deps
  }

  async mask(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<StepMask> {
    const { placer } = this.#deps
    const record = await placer.owned(actor, documentId)
    const layer = findStep(record.pipeline, layerId)?.step
    if (layer === undefined) throw new ValidationError(MISSING_STEP)
    if (!isPixelLayer(layer)) throw new ValidationError(NOT_A_PIXEL_LAYER)
    if (layer.mask !== undefined) throw new ValidationError(HAS_MASK_ALREADY)
    const { raster, frame } = await placer.raster(actor, record, layer)
    const part = await placer.part(
      actor,
      { record, step: layer, from: layer, inLayer: true, raster, frame },
      alphaOf(raster.data),
      { mode: 'add', strength: 100 },
      IMAGE_NAME,
    )
    return asStepMask(withAddedMaskStep(HIDE_ALL, part))
  }
}
