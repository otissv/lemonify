import sharp from 'sharp'

import { greysOnCanvas } from '@/features/masks/colour-range'
import type { ColourRangeJoin, LayerGreys } from '@/features/masks/colour-range'
import { canvasSize, maskAndSpace } from '@/features/masks/loaded-mask-shape'
import { HIDE_ALL, MaskStepSchema, asStepMask } from '@/features/masks/mask'
import type { MaskStep } from '@/features/masks/mask'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import type { LayerFrame } from '@/features/painting/layer-space'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ValidationError } from '../errors.ts'
import {
  pixelLayerIn,
  readLayerPixels,
} from '../painting/layer-pixels-reader.ts'
import type { LayerPixelsDeps } from '../painting/layer-pixels-reader.ts'
import type { SourceService } from './source-service.ts'

const MISSING_DOCUMENT = 'Document not found.'
const MISSING_STEP = 'That step is not in the pipeline.'
const NOTHING_TO_READ =
  'That layer has nothing to read: it has no image and no painting.'
const OWN_LAYER_ONLY =
  "A layer's own mask is made from that layer. Pin the mask to the canvas to make it from another layer."

export interface MaskPartPlacerDeps extends LayerPixelsDeps {
  documents: LayerPixelsDeps['documents'] & Pick<DocumentDao, 'findById'>
  /** Where the mask images are saved, as any upload is. */
  library: Pick<SourceService, 'upload'>
}

/** A pixel layer's own pixels as RGBA, and where they lie in it. */
export interface LayerRaster {
  data: Uint8Array
  width: number
  height: number
  left: number
  top: number
}

/** The mask a part is for and the pixel layer it is made from, checked. */
export interface MaskPartTarget {
  record: DocumentRecord
  step: PipelineStep
  from: PixelLayerStep
  /** Whether the part lies in the layer itself (its own mask) or over the canvas. */
  inLayer: boolean
  raster: LayerRaster
  frame: LayerFrame
}

async function* oneChunk(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes
}

function asValidation(error: unknown): unknown {
  return error instanceof InvalidChangeError
    ? new ValidationError(error.message, { cause: error })
    : error
}

/**
 * Makes a mask part from greys worked out on a pixel layer's own pixels, for
 * the website and the command line alike: Color Range's (masks decision 13)
 * and an AI tool's matte (AI tools decision 5). The greys are kept as a
 * greyscale image in the owner's library, which the part reads by its
 * brightness, laid pixel for pixel where the layer's pixels are: in the
 * layer for its own mask, over the canvas for a mask layer, a pinned mask or
 * the mask of a step that is not a layer.
 */
export class MaskPartPlacer {
  readonly #deps: MaskPartPlacerDeps

  constructor(deps: MaskPartPlacerDeps) {
    this.#deps = deps
  }

  async owned(actor: Actor, documentId: string): Promise<DocumentRecord> {
    return requireOwned(
      actor,
      await this.#deps.documents.findById(documentId),
      MISSING_DOCUMENT,
    )
  }

  /** The pixel layer's own pixels; refused when it has none. */
  async raster(
    actor: Actor,
    record: DocumentRecord,
    layer: PixelLayerStep,
  ): Promise<{ raster: LayerRaster; frame: LayerFrame }> {
    const { raster, frame } = await readLayerPixels(
      this.#deps,
      actor,
      record.id,
      record.pipeline.canvas,
      layer,
    )
    if (raster === undefined) throw new ValidationError(NOTHING_TO_READ)
    const { image, left, top } = raster
    return {
      raster: {
        data: image.data,
        width: image.width,
        height: image.height,
        left,
        top,
      },
      frame,
    }
  }

  /**
   * Checks that step `stepId` has a mask a part from pixel layer `fromId`
   * can be added to, and reads that layer's pixels. With `newMask`, a step
   * with no mask is taken as having a new one that follows it, which the
   * part's change gives it.
   */
  async target(
    actor: Actor,
    documentId: string,
    stepId: string,
    fromId: string,
    newMask = false,
  ): Promise<MaskPartTarget> {
    const record = await this.owned(actor, documentId)
    const found = findStep(record.pipeline, stepId)
    if (found === undefined) throw new ValidationError(MISSING_STEP)
    const step =
      newMask &&
      found.step.kind !== 'mask-layer' &&
      found.step.mask === undefined
        ? { ...found.step, mask: asStepMask(HIDE_ALL) }
        : found.step
    const inLayer = this.#inLayer(step)
    const from = pixelLayerIn(record.pipeline, fromId)
    if (inLayer && found.step.id !== from.id)
      throw new ValidationError(OWN_LAYER_ONLY)
    const { raster, frame } = await this.raster(actor, record, from)
    return { record, step: found.step, from, inLayer, raster, frame }
  }

  #inLayer(step: PipelineStep): boolean {
    try {
      return maskAndSpace(step).space.kind === 'layer'
    } catch (error) {
      throw asValidation(error)
    }
  }

  /** Saves the greys, worked out at the raster's size, and gives the part that reads them where the target's mask lies. */
  async part(
    actor: Actor,
    target: MaskPartTarget,
    greys: Uint8Array,
    join: ColourRangeJoin,
    imageName: string,
  ): Promise<MaskStep> {
    const { raster } = target
    const onLayer: LayerGreys = {
      greys,
      width: raster.width,
      height: raster.height,
      left: raster.left,
      top: raster.top,
    }
    if (target.inLayer) return this.#saved(actor, onLayer, join, imageName)
    const canvas = canvasSize(target.record.pipeline)
    return this.#saved(
      actor,
      {
        greys: greysOnCanvas(onLayer, target.frame, canvas),
        width: canvas.width,
        height: canvas.height,
        left: 0,
        top: 0,
      },
      join,
      imageName,
    )
  }

  async #saved(
    actor: Actor,
    { greys, width, height, left, top }: LayerGreys,
    join: ColourRangeJoin,
    imageName: string,
  ): Promise<MaskStep> {
    const png = await sharp(Buffer.from(greys), {
      raw: { width, height, channels: 1 },
    })
      .toColourspace('b-w')
      .png()
      .toBuffer()
    const source = await this.#deps.library.upload(
      actor,
      oneChunk(png),
      imageName,
    )
    return MaskStepSchema.parse({
      op: 'image',
      ...join,
      image: {
        sourceId: source.id,
        channel: 'brightness',
        fit: 'original',
        anchor: 'northwest',
        x: left,
        y: top,
        scale: 100,
        rotation: 0,
      },
    })
  }
}
