import { canvasOfSize } from '@/features/pipeline/canvas'
import type { Canvas, PictureSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import {
  isFillLayer,
  isPixelLayer,
  isLayerStep,
} from '@/features/pipeline/layer-kinds'
import type { LayerStep } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind, isContainerStep } from '@/features/pipeline/pipeline'
import type { Pipeline, PlanStep } from '@/features/pipeline/pipeline'
import { stepsBefore, stepsThrough } from '@/features/pipeline/step-input'

/** The longest side of a step's small picture, in pixels (decision 12 of the browser preview to-do). */
export const THUMBNAIL_MAX_SIZE = 96

/** Steps on a canvas: what one small picture shows. */
export interface ThumbnailPicture {
  canvas: Canvas
  steps: ReadonlyArray<PlanStep>
}

/** One small picture asked for: after a step, or of what it acts on when `before`; no picture when there is nothing to show. */
export interface ThumbnailShown {
  stepId: string
  before?: true
  picture?: ThumbnailPicture
}

/** The small pictures asked for: one after each of `stepIds`, one before each of `beforeStepIds`. */
export interface ThumbnailAsk {
  stepIds: ReadonlyArray<string>
  beforeStepIds: ReadonlyArray<string>
}

/** The canvas of what a layer draws on its own: its image's size, or the canvas of the document or workflow it uses; undefined when there is nothing to show. */
export type LayerCanvas = (layer: LayerStep) => Promise<Canvas | undefined>

/** Every step that does work, and each embedded document layer, which has a picture of its own to show, at any depth. */
export function thumbnailStepIds(steps: Pipeline['steps']): string[] {
  const ids: string[] = []
  for (const step of steps) {
    if (!isContainerStep(step)) {
      ids.push(step.id)
      continue
    }
    if (step.kind === PipelineStepKind.EmbeddedDocument) ids.push(step.id)
    ids.push(...thumbnailStepIds(step.steps))
  }
  return ids
}

function fittedSide(side: number, scale: number): number {
  return Math.max(1, Math.round(side * scale))
}

/** The size of a picture made small: inside `THUMBNAIL_MAX_SIZE` with its shape kept, and never larger than it is, as the server's thumbnail resize is. */
export function thumbnailSize(size: PictureSize): PictureSize {
  const longest = Math.max(size.width, size.height)
  if (longest <= THUMBNAIL_MAX_SIZE) return size
  const scale = THUMBNAIL_MAX_SIZE / longest
  return {
    width: fittedSide(size.width, scale),
    height: fittedSide(size.height, scale),
  }
}

/**
 * A layer shows only what it draws, as it is, on a canvas of its own size:
 * its image, or the document or workflow it uses. A painted pixel layer
 * shows its image and painting together on a canvas the size of the
 * document's, where its strokes were made, since paint may go past the
 * image; a pixel layer with a mask does too, since its mask is laid out on
 * the document's canvas with the layer where it sits unmoved. A fill layer shows its fill on a canvas the document's size too,
 * which its fill covers. Undefined for a layer with nothing to show.
 */
async function ownImage(
  layer: LayerStep,
  pipeline: Pipeline,
  layerCanvas: LayerCanvas,
): Promise<ThumbnailPicture | undefined> {
  const unplaced = { ...layer, ...DEFAULT_LAYER_SETTINGS }
  if (
    (isPixelLayer(layer) &&
      (layer.painting !== undefined || layer.mask !== undefined)) ||
    isFillLayer(layer)
  ) {
    const { width, height } = pipeline.canvas
    return { canvas: canvasOfSize(width, height), steps: [unplaced] }
  }
  const canvas = await layerCanvas(layer)
  return canvas === undefined ? undefined : { canvas, steps: [unplaced] }
}

/** What the small picture after a step shows: the picture it is drawn in up to and including it, or a layer's own image. Undefined when there is no such step, or it is off. */
async function afterPicture(
  pipeline: Pipeline,
  stepId: string,
  layerCanvas: LayerCanvas,
): Promise<ThumbnailPicture | undefined> {
  const through = stepsThrough(pipeline, stepId)
  const step = through?.at(-1)
  if (through === undefined || step === undefined || !step.enabled) {
    return undefined
  }
  if (isLayerStep(step)) return ownImage(step, pipeline, layerCanvas)
  return { canvas: pipeline.canvas, steps: through }
}

function beforePicture(
  pipeline: Pipeline,
  stepId: string,
): ThumbnailPicture | undefined {
  const ahead = stepsBefore(pipeline, stepId)
  return ahead === undefined
    ? undefined
    : { canvas: pipeline.canvas, steps: ahead }
}

/**
 * What each small picture asked for shows, in the order asked: the pictures
 * after the steps, then those before. The server's thumbnail job and the
 * browser engines both draw what this gives, so a step's small picture is the
 * same wherever it is drawn (decisions 12 and 36 of the browser preview
 * to-do).
 */
export async function thumbnailPictures(
  pipeline: Pipeline,
  ask: ThumbnailAsk,
  layerCanvas: LayerCanvas,
): Promise<ThumbnailShown[]> {
  const shown: ThumbnailShown[] = []
  for (const stepId of ask.stepIds) {
    const picture = await afterPicture(pipeline, stepId, layerCanvas)
    shown.push(picture === undefined ? { stepId } : { stepId, picture })
  }
  for (const stepId of ask.beforeStepIds) {
    const picture = beforePicture(pipeline, stepId)
    shown.push(
      picture === undefined
        ? { stepId, before: true }
        : { stepId, before: true, picture },
    )
  }
  return shown
}
