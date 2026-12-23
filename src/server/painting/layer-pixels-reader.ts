import { layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import {
  ONLY_PIXEL_LAYERS_PAINT,
  PAINTING_GONE,
} from '@/features/painting/painting'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { Size } from '@/features/pipeline/layer-geometry'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { withMaskImages } from '@/features/pipeline/plan/stroke-images'
import type { DocumentDao } from '../dao/document-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { ValidationError } from '../errors.ts'
import { ownedImage } from '../render/used-pictures.ts'
import { layerPixels } from '../tools/painted-layer.ts'
import type { PaintRaster } from '../tools/paint-raster.ts'
import type { PaintStroke } from '../tools/paint-renderer.ts'
import { decode } from '../tools/raw-pixels.ts'
import type { RawImage } from '../tools/raw-pixels.ts'
import type { SourceStore } from '../tools/source-store.ts'

const MISSING_STEP = 'That step is not in the pipeline.'
const IMAGE_GONE = 'This image is no longer available.'
const SELECTION_IMAGE_GONE =
  'An image that a selection painted under reads is no longer available.'

/** What reading a pixel layer's own pixels needs: its strokes, and its owner's images. */
export interface LayerPixelsDeps {
  documents: Pick<DocumentDao, 'strokeChain'>
  sources: SourceDao
  sourceStore: SourceStore
}

/** A pixel layer read as it is saved: its image, its own pixels at full size in its coordinates, and where it lies on the canvas. */
export interface ReadLayer {
  image: RawImage | undefined
  raster: PaintRaster | undefined
  frame: LayerFrame
}

/** The pixel layer `stepId` of the pipeline, refused in the core's words when it is not one. */
export function pixelLayerIn(
  pipeline: Pipeline,
  stepId: string,
): PixelLayerStep {
  const found = findStep(pipeline, stepId)
  if (found === undefined) throw new ValidationError(MISSING_STEP)
  if (!isPixelLayer(found.step))
    throw new ValidationError(ONLY_PIXEL_LAYERS_PAINT)
  return found.step
}

async function imageOf(
  deps: LayerPixelsDeps,
  actor: Actor,
  layer: PixelLayerStep,
): Promise<RawImage | undefined> {
  if (layer.sourceId === undefined) return undefined
  const source = await ownedImage(actor.userId, deps)(layer.sourceId)
  if (source === undefined) throw new ValidationError(IMAGE_GONE)
  return decode(source.path)
}

async function paintingOf(
  deps: LayerPixelsDeps,
  actor: Actor,
  documentId: string,
  layer: PixelLayerStep,
): Promise<ReadonlyArray<PaintStroke>> {
  const head = layer.painting?.head
  if (head === undefined) return []
  const chain = await deps.documents.strokeChain(documentId, head)
  if (chain.length === 0) throw new ValidationError(PAINTING_GONE)
  const strokes: PaintStroke[] = []
  for (const { stroke, digest } of chain) strokes.push({ stroke, digest })
  const readable = await withMaskImages(strokes, ownedImage(actor.userId, deps))
  if (readable === undefined) throw new ValidationError(SELECTION_IMAGE_GONE)
  return readable
}

/**
 * A pixel layer's own pixels as it is saved, its image and its painting, as
 * the paint bucket, the magic wand and Color Range read them (painting
 * decision 40, masks decision 13), with where the layer lies on `canvas`.
 */
export async function readLayerPixels(
  deps: LayerPixelsDeps,
  actor: Actor,
  documentId: string,
  canvas: Size,
  layer: PixelLayerStep,
): Promise<ReadLayer> {
  const image = await imageOf(deps, actor, layer)
  const painting = await paintingOf(deps, actor, documentId, layer)
  const settings = layerSettingsOf(layer)
  const raster = await layerPixels(canvas, image, painting, settings)
  return { image, raster, frame: layerFrame(canvas, image, settings) }
}
