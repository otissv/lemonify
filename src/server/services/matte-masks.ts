import sharp from 'sharp'
import type { OutputInfo } from 'sharp'

import type { DocumentView } from '@/features/documents/document'
import type { ColourRangeJoin } from '@/features/masks/colour-range'
import { maskWithAddedPart } from '@/features/masks/mask-parts'
import { findStep } from '@/features/pipeline/pipeline'
import type { Actor } from '../domain/actor.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import type { DocumentService } from './document-service.ts'
import type { MaskPartPlacer, MaskPartTarget } from './mask-part-placer.ts'

/** How often a matte is added again when the document changed between reading and saving it. */
const SAVE_ATTEMPTS = 3
const WRONG_SIZE =
  "The matte is not the size of the layer's pixels; the layer may have changed. Run it again."
const STEP_GONE = 'That step is no longer in the pipeline.'

export interface MatteMasksDeps {
  placer: MaskPartPlacer
  documents: Pick<DocumentService, 'get' | 'change'>
}

/**
 * Adds an AI tool's matte to a step's mask (AI tools decision 5), wherever
 * the matte was worked out: by the GPU worker, or by the browser. The matte
 * is greys of the pixel layer's own pixels; it is saved to the library as an
 * image part and added to the end of the mask's list as one change, which
 * undo takes back. The layer's pixels are never changed.
 */
export class MatteMasks {
  readonly #deps: MatteMasksDeps

  constructor(deps: MatteMasksDeps) {
    this.#deps = deps
  }

  /** Checks that step `stepId` can take a matte of pixel layer `fromId` (the step itself when left out), and reads the layer's pixels. */
  target(
    actor: Actor,
    documentId: string,
    stepId: string,
    fromId?: string,
  ): Promise<MaskPartTarget> {
    return this.#deps.placer.target(
      actor,
      documentId,
      stepId,
      fromId ?? stepId,
      true,
    )
  }

  /** The target's pixel layer's own pixels as an RGBA PNG, for the browser to work a matte out from (AI tools decision 7). */
  async picture(target: MaskPartTarget): Promise<Uint8Array> {
    const { data, width, height } = target.raster
    return sharp(data, { raw: { width, height, channels: 4 } })
      .png()
      .toBuffer()
  }

  /** The greys of a one-channel matte PNG, which must be the size of the target's pixels. */
  async greysOf(target: MaskPartTarget, png: Uint8Array): Promise<Uint8Array> {
    let decoded: { data: Buffer; info: OutputInfo }
    try {
      decoded = await sharp(png)
        .extractChannel(0)
        .raw()
        .toBuffer({ resolveWithObject: true })
    } catch (error) {
      throw new ValidationError('The matte is not an image.', { cause: error })
    }
    const { raster } = target
    if (
      decoded.info.width !== raster.width ||
      decoded.info.height !== raster.height
    )
      throw new ValidationError(WRONG_SIZE)
    return new Uint8Array(decoded.data)
  }

  /** Saves the matte as an image part and adds it to the step's mask; gives the changed document. */
  async apply(
    actor: Actor,
    target: MaskPartTarget,
    greys: Uint8Array,
    join: ColourRangeJoin,
    imageName: string,
  ): Promise<DocumentView> {
    const part = await this.#deps.placer.part(
      actor,
      target,
      greys,
      join,
      imageName,
    )
    const { documents } = this.#deps
    for (let attempt = 1; ; attempt += 1) {
      const current = await documents.get(actor, target.record.id)
      const found = findStep(current.pipeline, target.step.id)
      if (found === undefined) throw new ValidationError(STEP_GONE)
      try {
        return await documents.change(actor, current.id, current.revision, {
          type: 'set-mask',
          stepId: found.step.id,
          mask: maskWithAddedPart(found.step, part),
        })
      } catch (error) {
        if (!(error instanceof ConflictError) || attempt >= SAVE_ATTEMPTS)
          throw error
      }
    }
  }
}
