import sharp from 'sharp'

import {
  ColourRangeJoinSchema,
  ColourRangeSchema,
  colourRangeGreys,
  greysOnCanvas,
} from '@/features/masks/colour-range'
import type {
  ColourRange,
  ColourRangeJoin,
  LayerGreys,
} from '@/features/masks/colour-range'
import { canvasSize, maskAndSpace } from '@/features/masks/loaded-mask-shape'
import { MaskStepSchema } from '@/features/masks/mask'
import type { MaskStep } from '@/features/masks/mask'
import type { SelectionShape } from '@/features/painting/selection'
import { AppliedMaskSchema } from '@/features/painting/stroke'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import type { LayerFrame } from '@/features/painting/layer-space'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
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
const NOTHING_TO_SAMPLE =
  'That layer has nothing to sample: it has no image and no painting.'
const OWN_LAYER_ONLY =
  "A layer's own mask takes its colours from that layer. Pin the mask to the canvas to take them from another layer."
/** The name Color Range's mask images are saved to the library under. */
const IMAGE_NAME = 'colour-range.png'

export interface ColourRangeServiceDeps extends LayerPixelsDeps {
  documents: LayerPixelsDeps['documents'] & Pick<DocumentDao, 'findById'>
  /** Where the mask images Color Range makes are saved, as any upload is. */
  library: Pick<SourceService, 'upload'>
}

function asValidation(error: unknown): unknown {
  return error instanceof InvalidChangeError
    ? new ValidationError(error.message, { cause: error })
    : error
}

function checkedRange(range: unknown): ColourRange {
  const checked = ColourRangeSchema.safeParse(range)
  if (checked.success) return checked.data
  throw new ValidationError(
    checked.error.issues[0]?.message ?? 'That colour range is not valid.',
  )
}

async function* oneChunk(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes
}

/**
 * Color Range (masks decision 13), for the website and the command line
 * alike: the greys of a pixel layer's own pixels by how near each is to the
 * colours sampled, worked out once from the layer as it is saved, as the
 * magic wand's area is. They are kept as a greyscale image in the owner's
 * library, which a selection loads as a mask and a mask's list takes as an
 * image part read by its brightness, so every engine draws them as it draws
 * any mask image.
 */
export class ColourRangeService {
  readonly #deps: ColourRangeServiceDeps

  constructor(deps: ColourRangeServiceDeps) {
    this.#deps = deps
  }

  /** The selection shape for Color Range on pixel layer `layerId`, from its own pixels; joined to its selection by `set-selection` as any shape. */
  async selectionShape(
    actor: Actor,
    documentId: string,
    layerId: string,
    range: ColourRange,
  ): Promise<SelectionShape> {
    const asked = checkedRange(range)
    const record = await this.#owned(actor, documentId)
    const layer = pixelLayerIn(record.pipeline, layerId)
    const { greys } = await this.#layerGreys(actor, record, layer, asked)
    const part = await this.#part(actor, greys, { mode: 'add', strength: 100 })
    const mask = AppliedMaskSchema.parse({
      mask: { density: 100, steps: [part] },
      canvas: canvasSize(record.pipeline),
    })
    return { kind: 'mask', mask }
  }

  /**
   * The part Color Range adds to step `stepId`'s mask, from the colours of
   * pixel layer `fromId`: laid where that layer's pixels are in the mask's
   * space, the canvas for a mask layer or a pinned mask, or the layer itself
   * for a layer's own mask, which only that layer's colours can make.
   */
  async maskPart(
    actor: Actor,
    documentId: string,
    stepId: string,
    fromId: string,
    range: ColourRange,
    join: ColourRangeJoin,
  ): Promise<MaskStep> {
    const asked = checkedRange(range)
    const joining = ColourRangeJoinSchema.safeParse(join)
    if (!joining.success)
      throw new ValidationError(
        joining.error.issues[0]?.message ?? 'Say how the part joins the mask.',
      )
    const record = await this.#owned(actor, documentId)
    const found = findStep(record.pipeline, stepId)
    if (found === undefined) throw new ValidationError(MISSING_STEP)
    const space = this.#spaceOf(found.step)
    const from = pixelLayerIn(record.pipeline, fromId)
    if (space.kind === 'layer' && space.layer.id !== from.id)
      throw new ValidationError(OWN_LAYER_ONLY)
    const { greys, frame } = await this.#layerGreys(actor, record, from, asked)
    if (space.kind === 'layer') return this.#part(actor, greys, joining.data)
    const canvas = canvasSize(record.pipeline)
    const placed: LayerGreys = {
      greys: greysOnCanvas(greys, frame, canvas),
      width: canvas.width,
      height: canvas.height,
      left: 0,
      top: 0,
    }
    return this.#part(actor, placed, joining.data)
  }

  #spaceOf(step: Parameters<typeof maskAndSpace>[0]) {
    try {
      return maskAndSpace(step).space
    } catch (error) {
      throw asValidation(error)
    }
  }

  async #owned(actor: Actor, documentId: string): Promise<DocumentRecord> {
    return requireOwned(
      actor,
      await this.#deps.documents.findById(documentId),
      MISSING_DOCUMENT,
    )
  }

  /** The layer's Color Range greys in its own coordinates, and where it lies on the canvas. */
  async #layerGreys(
    actor: Actor,
    record: DocumentRecord,
    layer: PixelLayerStep,
    range: ColourRange,
  ): Promise<{ greys: LayerGreys; frame: LayerFrame }> {
    const { raster, frame } = await readLayerPixels(
      this.#deps,
      actor,
      record.id,
      record.pipeline.canvas,
      layer,
    )
    if (raster === undefined) throw new ValidationError(NOTHING_TO_SAMPLE)
    const { image, left, top } = raster
    return {
      greys: {
        greys: colourRangeGreys(image.data, image.width, image.height, range),
        width: image.width,
        height: image.height,
        left,
        top,
      },
      frame,
    }
  }

  /** Saves the greys to the library and gives the image part that reads them, placed pixel for pixel where they were worked out. */
  async #part(
    actor: Actor,
    { greys, width, height, left, top }: LayerGreys,
    join: ColourRangeJoin,
  ): Promise<MaskStep> {
    const png = await sharp(Buffer.from(greys), {
      raw: { width, height, channels: 1 },
    })
      .png()
      .toBuffer()
    const source = await this.#deps.library.upload(
      actor,
      oneChunk(png),
      IMAGE_NAME,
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
