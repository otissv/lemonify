import sharp from 'sharp'
import { z } from 'zod'

import { maskPainting } from '@/features/masks/applied-mask-stroke'
import type { AppliedMaskReads } from '@/features/masks/applied-mask-stroke'
import { loadedMaskShape } from '@/features/masks/loaded-mask-shape'
import { transferredMask } from '@/features/masks/mask-transfer'
import type { StepMask } from '@/features/masks/mask'
import { maskOf, stepsSourceIds } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import {
  MASK_VIEW_OF,
  maskViewPicture,
  maskViewSelection,
} from '@/features/masks/mask-view'
import type { DrawnMaskView, MaskViewOf } from '@/features/masks/mask-view'
import { SelectionSchema } from '@/features/painting/selection'
import type { Selection, SelectionShape } from '@/features/painting/selection'
import {
  MAX_OUTLINE_SIDE,
  selectionOutline,
  selectionOutlineScale,
} from '@/features/painting/selection-outline'
import type { DrawnOutline } from '@/features/painting/selection-outline'
import { StrokeClipSchema } from '@/features/painting/stroke'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { findStep, PipelineStepKind } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import type { DocumentDao, DocumentRecord } from '../dao/document-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ValidationError } from '../errors.ts'
import { ownedImage } from '../render/used-pictures.ts'
import { loadedMaskInputs } from '../tools/loaded-mask-inputs.ts'
import type { SourceStore } from '../tools/source-store.ts'

const MISSING_DOCUMENT = 'Document not found.'

function asValidation(error: unknown): unknown {
  return error instanceof InvalidChangeError
    ? new ValidationError(error.message, { cause: error })
    : error
}

export interface MaskServiceDeps {
  documents: Pick<DocumentDao, 'findById' | 'strokeChain'>
  sources: SourceDao
  sourceStore: SourceStore
}

const OUTLINE_REQUEST = z.object({
  selection: SelectionSchema,
  clip: StrokeClipSchema,
  longestSide: z.number().int().min(1).max(MAX_OUTLINE_SIDE),
})
const IMAGE_GONE = 'An image the selection reads is no longer available.'
const VIEW_REQUEST = z.object({
  of: z.enum(MASK_VIEW_OF),
  clip: StrokeClipSchema,
  longestSide: z.number().int().min(1).max(MAX_OUTLINE_SIDE),
})
const MISSING_STEP = 'That step is not in the pipeline.'
const NO_MASK_TO_SHOW = 'That step has no mask to show.'
const QUICK_MASK_PIXEL_LAYER = 'Quick Mask works on a pixel layer only.'

/** A step's own mask, or a mask layer's; refused for a step with none. */
function maskOfStep(step: PipelineStep): Mask {
  if (step.kind === PipelineStepKind.MaskLayer) return step.mask
  if (step.mask === undefined) throw new ValidationError(NO_MASK_TO_SHOW)
  return maskOf(step.mask)
}

/**
 * Loads a mask as a selection (masks decision 16), for the website and the
 * command line alike: the selection shape that carries a step's mask whole,
 * greys and painting included, onto a pixel layer, from the document as it
 * is saved. The shape joins the layer's selection through the
 * `set-selection` change, as any shape does.
 */
export class MaskService {
  readonly #deps: MaskServiceDeps

  constructor(deps: MaskServiceDeps) {
    this.#deps = deps
  }

  /** The shape that loads step `stepId`'s mask onto pixel layer `layerId`, refused in the core's words when it cannot be made. */
  async loadedMaskShape(
    actor: Actor,
    documentId: string,
    stepId: string,
    layerId: string,
  ): Promise<SelectionShape> {
    const record = await this.#owned(actor, documentId)
    try {
      return await loadedMaskShape(
        this.#reads(record),
        record.pipeline,
        stepId,
        layerId,
      )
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

  /** What making a mask's shape reads of the document: its strokes, and the sizes of its owner's images. */
  #reads(record: DocumentRecord): AppliedMaskReads {
    const { documents, sources } = this.#deps
    return {
      strokeChain: (head) => documents.strokeChain(record.id, head),
      imageSize: async (sourceId) => {
        const source = await sources.findById(sourceId)
        return source === null || source.ownerId !== record.ownerId
          ? undefined
          : { width: source.width, height: source.height }
      },
    }
  }

  /** The mask step `fromId`'s mask becomes on step `toId` when moved or copied there (masks decision 17), from the document as it is saved, refused in the core's words when it cannot be. */
  async transferredMask(
    actor: Actor,
    documentId: string,
    fromId: string,
    toId: string,
  ): Promise<StepMask> {
    const record = await this.#owned(actor, documentId)
    try {
      return await transferredMask(
        this.#reads(record),
        record.pipeline,
        fromId,
        toId,
      )
    } catch (error) {
      throw asValidation(error)
    }
  }

  /**
   * The edge of a selection that loads a mask only the server can read
   * (masks decision 16): its library images or its painting. Drawn with the
   * shared outline code, as the browser draws every other selection's edge,
   * for the screen only.
   */
  async selectionOutline(
    actor: Actor,
    selection: Selection,
    clip: ReadonlyArray<readonly [number, number]>,
    longestSide: number,
  ): Promise<DrawnOutline> {
    const asked = OUTLINE_REQUEST.safeParse({ selection, clip, longestSide })
    if (!asked.success)
      throw new ValidationError('That selection outline cannot be drawn.')
    const paths = await this.#imagePaths(actor, asked.data.selection)
    const scale = selectionOutlineScale(asked.data.clip, asked.data.longestSide)
    const inputsOf = await loadedMaskInputs(
      asked.data.selection.steps,
      { x: scale, y: scale },
      (sourceId) => paths.get(sourceId),
    )
    const outline = selectionOutline(
      asked.data.selection,
      asked.data.clip,
      asked.data.longestSide,
      inputsOf,
    )
    const png = await sharp(Buffer.from(outline.data.buffer), {
      raw: { width: outline.width, height: outline.height, channels: 4 },
    })
      .png()
      .toBuffer()
    return {
      box: outline.box,
      scale: outline.scale,
      width: outline.width,
      height: outline.height,
      png: png.toString('base64'),
    }
  }

  /**
   * A mask's greys as the canvas shows them while it is edited (masks
   * section 6), for a mask only the server can read: its painting, or library
   * images. `of` is `mask` for a step's own mask or a mask layer's, and
   * `selection` for a pixel layer's selection in Quick Mask; both are read
   * from the document as it is saved. Drawn over `clip`, the part of the
   * mask's space on the canvas, for the screen only.
   */
  async maskView(
    actor: Actor,
    documentId: string,
    stepId: string,
    of: MaskViewOf,
    clip: ReadonlyArray<readonly [number, number]>,
    longestSide: number,
  ): Promise<DrawnMaskView> {
    const asked = VIEW_REQUEST.safeParse({ of, clip, longestSide })
    if (!asked.success) throw new ValidationError('That mask cannot be shown.')
    const record = await this.#owned(actor, documentId)
    const step = findStep(record.pipeline, stepId)?.step
    if (step === undefined) throw new ValidationError(MISSING_STEP)
    const selection = await this.#viewedSelection(record, step, asked.data.of)
    const scale = selectionOutlineScale(asked.data.clip, asked.data.longestSide)
    const paths =
      selection === undefined
        ? new Map<string, string>()
        : await this.#imagePaths(actor, selection)
    const inputsOf = await loadedMaskInputs(
      selection?.steps ?? [],
      { x: scale, y: scale },
      (sourceId) => paths.get(sourceId),
    )
    const picture = maskViewPicture(
      selection,
      asked.data.clip,
      asked.data.longestSide,
      inputsOf,
    )
    const png = await sharp(Buffer.from(picture.greys.buffer), {
      raw: { width: picture.width, height: picture.height, channels: 1 },
    })
      .png()
      .toBuffer()
    return {
      box: picture.box,
      scale: picture.scale,
      width: picture.width,
      height: picture.height,
      png: png.toString('base64'),
    }
  }

  /** What `maskView` works out: a pixel layer's selection, or a mask loaded whole with its painting's strokes. */
  async #viewedSelection(
    record: DocumentRecord,
    step: PipelineStep,
    of: MaskViewOf,
  ): Promise<Selection | undefined> {
    if (of === 'selection') {
      if (!isPixelLayer(step)) throw new ValidationError(QUICK_MASK_PIXEL_LAYER)
      return step.selection
    }
    const mask = maskOfStep(step)
    try {
      const painting = await maskPainting(this.#reads(record), mask.painting)
      return maskViewSelection(mask, record.pipeline.canvas, painting)
    } catch (error) {
      throw asValidation(error)
    }
  }

  /** The files of the library images the selection reads, each the actor's. */
  async #imagePaths(
    actor: Actor,
    selection: Selection,
  ): Promise<Map<string, string>> {
    const image = ownedImage(actor.userId, this.#deps)
    const paths = new Map<string, string>()
    for (const id of stepsSourceIds(selection.steps)) {
      const found = await image(id)
      if (found === undefined) throw new ValidationError(IMAGE_GONE)
      paths.set(id, found.path)
    }
    return paths
  }
}
