import {
  ColourRangeJoinSchema,
  ColourRangeSchema,
  colourRangeGreys,
} from '@/features/masks/colour-range'
import type {
  ColourRange,
  ColourRangeJoin,
} from '@/features/masks/colour-range'
import { canvasSize } from '@/features/masks/loaded-mask-shape'
import type { MaskStep } from '@/features/masks/mask'
import type { SelectionShape } from '@/features/painting/selection'
import { CarriedMaskSchema } from '@/features/painting/stroke'
import { pixelLayerIn } from '../painting/layer-pixels-reader.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import type { MaskPartPlacer, MaskPartTarget } from './mask-part-placer.ts'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

/** The name Color Range's mask images are saved to the library under. */
const IMAGE_NAME = 'colour-range.png'

export interface ColourRangeServiceDeps {
  /** Reads the layer's pixels and saves the greys as a mask part. */
  placer: MaskPartPlacer
}

function checkedRange(range: unknown): ColourRange {
  const checked = ColourRangeSchema.safeParse(range)
  if (checked.success) return checked.data
  throw new ValidationError(
    writtenIssueMessage(checked.error, 'That colour range is not valid.'),
  )
}

function checkedJoin(join: unknown): ColourRangeJoin {
  const joining = ColourRangeJoinSchema.safeParse(join)
  if (joining.success) return joining.data
  throw new ValidationError(
    writtenIssueMessage(joining.error, 'Say how the part joins the mask.'),
  )
}

function greysOf(target: MaskPartTarget, range: ColourRange): Uint8Array {
  const { data, width, height } = target.raster
  return colourRangeGreys(data, width, height, range)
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
    const { placer } = this.#deps
    const record = await placer.owned(actor, documentId)
    const layer = pixelLayerIn(record.pipeline, layerId)
    const { raster, frame } = await placer.raster(actor, record, layer)
    const target: MaskPartTarget = {
      record,
      step: layer,
      from: layer,
      inLayer: true,
      raster,
      frame,
    }
    const part = await placer.part(
      actor,
      target,
      greysOf(target, asked),
      { mode: 'add', strength: 100 },
      IMAGE_NAME,
    )
    const mask = CarriedMaskSchema.parse({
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
    const joining = checkedJoin(join)
    const { placer } = this.#deps
    const target = await placer.target(actor, documentId, stepId, fromId)
    return placer.part(
      actor,
      target,
      greysOf(target, asked),
      joining,
      IMAGE_NAME,
    )
  }
}
