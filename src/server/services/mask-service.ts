import sharp from 'sharp'
import { z } from 'zod'

import type { AppliedMaskReads } from '@/features/masks/applied-mask-stroke'
import { loadedMaskShape } from '@/features/masks/loaded-mask-shape'
import { transferredMask } from '@/features/masks/mask-transfer'
import type { StepMask } from '@/features/masks/mask'
import { stepsSourceIds } from '@/features/masks/mask'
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
