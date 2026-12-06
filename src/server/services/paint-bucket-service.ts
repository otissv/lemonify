import {
  BucketAreaError,
  findBucketAreaWithin,
} from '@/features/painting/bucket-area'
import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import {
  ONLY_PIXEL_LAYERS_PAINT,
  PAINTING_GONE,
} from '@/features/painting/painting'
import {
  BucketRequestSchema,
  StrokeClipSchema,
  strokeProblem,
} from '@/features/painting/stroke'
import type {
  BucketRequest,
  BucketStroke,
  Stroke,
} from '@/features/painting/stroke'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import type { DocumentDao } from '../dao/document-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ValidationError } from '../errors.ts'
import { ownedImage } from '../render/used-pictures.ts'
import { layerPixels } from '../tools/painted-layer.ts'
import type { PaintStroke } from '../tools/paint-renderer.ts'
import { decode } from '../tools/raw-pixels.ts'
import type { RawImage } from '../tools/raw-pixels.ts'
import type { SourceStore } from '../tools/source-store.ts'

const MISSING_DOCUMENT = 'Document not found.'
const MISSING_STEP = 'That step is not in the pipeline.'
const IMAGE_GONE = 'This image is no longer available.'

export interface PaintBucketServiceDeps {
  documents: Pick<DocumentDao, 'findById' | 'strokeChain'>
  sources: SourceDao
  sourceStore: SourceStore
}

/**
 * Finds the area a paint bucket fills (decisions 35 and 40 of the painting
 * to-do), for the website and the command line alike: from the layer's own
 * pixels at full size, its image and its painting as saved, once, when the
 * bucket is used. The stroke it gives is saved by the `add-stroke` change
 * as any stroke is, and draws the same everywhere since it carries its area.
 */
export class PaintBucketService {
  readonly #deps: PaintBucketServiceDeps

  constructor(deps: PaintBucketServiceDeps) {
    this.#deps = deps
  }

  /** The bucket stroke for a click on the pixel layer `stepId`, its area found from the layer as it is saved now. */
  async stroke(
    actor: Actor,
    documentId: string,
    stepId: string,
    request: BucketRequest,
  ): Promise<BucketStroke> {
    const asked = BucketRequestSchema.safeParse(request)
    if (!asked.success) throw new ValidationError(requestProblem(request))
    const record = requireOwned(
      actor,
      await this.#deps.documents.findById(documentId),
      MISSING_DOCUMENT,
    )
    const layer = pixelLayerIn(record.pipeline, stepId)
    const image = await this.#image(actor, layer)
    const painting = await this.#painting(documentId, layer)
    const { canvas } = record.pipeline
    const settings = layerSettingsOf(layer)
    const clip: Stroke['clip'] = StrokeClipSchema.parse(
      canvasClip(canvas, layerFrame(canvas, image, settings)),
    )
    const raster = await layerPixels(canvas, image, painting, settings)
    const picture =
      raster === undefined
        ? undefined
        : { ...raster.image, left: raster.left, top: raster.top }
    try {
      const area = findBucketAreaWithin(picture, clip, asked.data)
      return { tool: 'bucket', ...asked.data, area, clip }
    } catch (error) {
      if (error instanceof BucketAreaError)
        throw new ValidationError(error.message)
      throw error
    }
  }

  async #image(
    actor: Actor,
    layer: PixelLayerStep,
  ): Promise<RawImage | undefined> {
    if (layer.sourceId === undefined) return undefined
    const source = await ownedImage(actor.userId, this.#deps)(layer.sourceId)
    if (source === undefined) throw new ValidationError(IMAGE_GONE)
    return decode(source.path)
  }

  async #painting(
    documentId: string,
    layer: PixelLayerStep,
  ): Promise<PaintStroke[]> {
    const head = layer.painting?.head
    if (head === undefined) return []
    const chain = await this.#deps.documents.strokeChain(documentId, head)
    if (chain.length === 0) throw new ValidationError(PAINTING_GONE)
    const strokes: PaintStroke[] = []
    for (const { stroke, digest } of chain) strokes.push({ stroke, digest })
    return strokes
  }
}

function pixelLayerIn(
  pipeline: Parameters<typeof findStep>[0],
  stepId: string,
): PixelLayerStep {
  const found = findStep(pipeline, stepId)
  if (found === undefined) throw new ValidationError(MISSING_STEP)
  if (!isPixelLayer(found.step))
    throw new ValidationError(ONLY_PIXEL_LAYERS_PAINT)
  return found.step
}

/** What is wrong with a request, at its field, as a stroke's problem is named. */
function requestProblem(request: BucketRequest): string {
  const filler = { top: 0, rows: [] }
  const clip = [
    [0, 0],
    [1, 0],
    [1, 1],
    [0, 1],
  ]
  return (
    strokeProblem({ ...request, tool: 'bucket', area: filler, clip }) ??
    'That bucket fill is not valid.'
  )
}
