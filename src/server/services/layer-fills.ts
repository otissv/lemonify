import sharp from 'sharp'
import type { OutputInfo } from 'sharp'

import { rasterArea } from '@/features/ai/object-area'
import type { ObjectArea, StoredArea } from '@/features/ai/object-area'
import type { DocumentView } from '@/features/documents/document'
import type { LayerFrame } from '@/features/painting/layer-space'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { areaBounds, inpaintCrop } from '@/lib/ai/inpaint'
import type { InpaintCropSpec, InpaintFill, PixelBox } from '@/lib/ai/inpaint'
import { storedAreaGreys, storedAreaPng } from '../ai/stored-area.ts'
import type { DocumentRecord } from '../dao/document-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import { pixelLayerIn } from '../painting/layer-pixels-reader.ts'
import type { DocumentService } from './document-service.ts'
import type { LayerRaster, MaskPartPlacer } from './mask-part-placer.ts'
import type { SourceService } from './source-service.ts'

const RGBA = 4
/** How often the new layer is added again when the document changed between reading and saving it. */
const SAVE_ATTEMPTS = 3
const LAYER_GONE = 'That layer is no longer in the pipeline.'
const NOT_A_MASK = 'The area is not an image.'
const MASK_WRONG_SIZE =
  "The area image is not the size of the layer's pixels. Make it as big as the picture of the layer."
const FILL_WRONG_SIZE =
  'The fill is not the size of the crop around the area; the layer may have changed. Run it again.'

export interface LayerFillsDeps {
  placer: Pick<MaskPartPlacer, 'owned' | 'raster'>
  documents: Pick<DocumentService, 'get' | 'change'>
  /** Where the fills are saved, as any upload is. */
  library: Pick<SourceService, 'upload'>
}

/** The pixel layer a fill is worked out for, its own pixels and where it lies. */
export interface FillTarget {
  record: DocumentRecord
  layer: PixelLayerStep
  raster: LayerRaster
  frame: LayerFrame
}

/** What the new layer and its saved image are called, by the tool that filled it. */
export interface LayerFillNames {
  layerName: string
  imageName: string
}

/** The area as a tool reads it: with the area image the command line may give, and what it says when the area covers none of the layer. */
export interface AreaReading {
  nothing: string
  mask?: Uint8Array
}

async function* oneChunk(bytes: Uint8Array): AsyncIterable<Uint8Array> {
  yield bytes
}

/** The layer's own surface in its coordinates: its image at scale 100, which the new layer's image covers. */
function surfaceOf(frame: LayerFrame): PixelBox {
  return {
    left: Math.round(frame.centre.x - frame.natural.width / 2),
    top: Math.round(frame.centre.y - frame.natural.height / 2),
    width: frame.natural.width,
    height: frame.natural.height,
  }
}

async function maskGreys(
  png: Uint8Array,
  raster: LayerRaster,
): Promise<Uint8Array> {
  let decoded: { data: Buffer; info: OutputInfo }
  try {
    decoded = await sharp(png)
      .extractChannel(0)
      .raw()
      .toBuffer({ resolveWithObject: true })
  } catch (error) {
    throw new ValidationError(NOT_A_MASK, { cause: error })
  }
  if (
    decoded.info.width !== raster.width ||
    decoded.info.height !== raster.height
  )
    throw new ValidationError(MASK_WRONG_SIZE)
  return decoded.data
}

/**
 * Adds what Object removal or generative fill fills as a new pixel layer
 * above the layer it worked on (AI tools decisions 19 and 104), wherever the
 * fill was worked out: by the GPU worker, or, for Object removal, by the
 * browser. The fill is saved to the library once, on an
 * image the size of the layer's own surface, transparent but for the area,
 * and the new layer is placed as the old one is, so the fill lands over what
 * it hides. The old layer is never changed; hiding or deleting the new one
 * takes the removal back.
 */
export class LayerFills {
  readonly #deps: LayerFillsDeps

  constructor(deps: LayerFillsDeps) {
    this.#deps = deps
  }

  /** Checks that `layerId` is a pixel layer of the person's document, and reads its own pixels. */
  async target(
    actor: Actor,
    documentId: string,
    layerId: string,
  ): Promise<FillTarget> {
    const record = await this.#deps.placer.owned(actor, documentId)
    const layer = pixelLayerIn(record.pipeline, layerId)
    const { raster, frame } = await this.#deps.placer.raster(
      actor,
      record,
      layer,
    )
    return { record, layer, raster, frame }
  }

  /** The target's own pixels as an RGBA PNG, for the browser to fill. */
  async picture(target: FillTarget): Promise<Uint8Array> {
    const { data, width, height } = target.raster
    return sharp(data, { raw: { width, height, channels: RGBA } })
      .png()
      .toBuffer()
  }

  /** The strokes and rectangles, and the area image the command line may give, as greys of the layer's own pixels in the box they cover; refused when they cover none of them. */
  async storedArea(
    target: FillTarget,
    area: ObjectArea,
    { nothing, mask }: AreaReading,
  ): Promise<StoredArea> {
    const { raster } = target
    const greys = rasterArea(area, {
      left: raster.left,
      top: raster.top,
      width: raster.width,
      height: raster.height,
    })
    if (mask !== undefined) {
      const given = await maskGreys(mask, raster)
      for (let index = 0; index < greys.length; index += 1)
        greys[index] = Math.max(greys[index] ?? 0, given[index] ?? 0)
    }
    const bounds = areaBounds(greys, raster.width, raster.height)
    if (bounds === undefined) throw new ValidationError(nothing)
    const cropped = new Uint8Array(bounds.width * bounds.height)
    for (let y = 0; y < bounds.height; y += 1) {
      const from = (bounds.top + y) * raster.width + bounds.left
      cropped.set(greys.subarray(from, from + bounds.width), y * bounds.width)
    }
    return {
      ...bounds,
      png: await storedAreaPng(cropped, bounds.width, bounds.height),
    }
  }

  /** The crop the model fills for this area on the target's pixels, as the engine and the browser work it out (decisions 20 and 102). */
  async crop(
    target: FillTarget,
    area: StoredArea,
    spec: InpaintCropSpec,
    nothing: string,
  ): Promise<PixelBox> {
    const { width, height } = target.raster
    let greys: Uint8Array
    try {
      greys = await storedAreaGreys(area, width, height)
    } catch (error) {
      throw new ValidationError(
        error instanceof Error ? error.message : String(error),
        { cause: error },
      )
    }
    const bounds = areaBounds(greys, width, height)
    if (bounds === undefined) throw new ValidationError(nothing)
    return inpaintCrop(bounds, { width, height }, spec)
  }

  /** A fill PNG worked out for `crop`, read as RGBA; refused when it is not the crop's size. */
  async fillOf(png: Uint8Array, crop: PixelBox): Promise<InpaintFill> {
    let decoded: { data: Buffer; info: OutputInfo }
    try {
      decoded = await sharp(png)
        .ensureAlpha()
        .raw()
        .toBuffer({ resolveWithObject: true })
    } catch (error) {
      throw new ValidationError('The fill is not an image.', { cause: error })
    }
    if (
      decoded.info.width !== crop.width ||
      decoded.info.height !== crop.height ||
      decoded.info.channels !== RGBA
    )
      throw new ValidationError(FILL_WRONG_SIZE)
    return { ...crop, data: new Uint8Array(decoded.data) }
  }

  /** Saves the fill and adds the new pixel layer above the target, as one change; gives the changed document and the new layer's id. */
  async apply(
    actor: Actor,
    target: FillTarget,
    fill: InpaintFill,
    names: LayerFillNames,
  ): Promise<{ document: DocumentView; layerId: string }> {
    const sourceId = await this.#saved(actor, target, fill, names.imageName)
    const step = {
      ...createPixelLayerStep(sourceId),
      ...layerSettingsOf(target.layer),
      name: names.layerName,
    }
    const { documents } = this.#deps
    for (let attempt = 1; ; attempt += 1) {
      const current = await documents.get(actor, target.record.id)
      const found = findStep(current.pipeline, target.layer.id)
      if (found === undefined) throw new ValidationError(LAYER_GONE)
      try {
        const document = await documents.change(
          actor,
          current.id,
          current.revision,
          {
            type: 'add-step',
            step,
            index: found.index + 1,
            ...(found.parentId === undefined
              ? {}
              : { parentId: found.parentId }),
          },
        )
        return { document, layerId: step.id }
      } catch (error) {
        if (!(error instanceof ConflictError) || attempt >= SAVE_ATTEMPTS)
          throw error
      }
    }
  }

  async #saved(
    actor: Actor,
    target: FillTarget,
    fill: InpaintFill,
    imageName: string,
  ): Promise<string> {
    const surface = surfaceOf(target.frame)
    const left = target.raster.left + fill.left - surface.left
    const top = target.raster.top + fill.top - surface.top
    const image = new Uint8Array(surface.width * surface.height * RGBA)
    for (let y = 0; y < fill.height; y += 1) {
      const row = top + y
      if (row < 0 || row >= surface.height) continue
      for (let x = 0; x < fill.width; x += 1) {
        const column = left + x
        if (column < 0 || column >= surface.width) continue
        const from = (y * fill.width + x) * RGBA
        image.set(
          fill.data.subarray(from, from + RGBA),
          (row * surface.width + column) * RGBA,
        )
      }
    }
    const png = await sharp(Buffer.from(image), {
      raw: { width: surface.width, height: surface.height, channels: RGBA },
    })
      .png()
      .toBuffer()
    const source = await this.#deps.library.upload(
      actor,
      oneChunk(png),
      imageName,
    )
    return source.id
  }
}
