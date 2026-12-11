import {
  canvasOnLayer,
  cornersOf,
  maskPainting,
  pixelLayerFrame,
} from '@/features/masks/mask-reads'
import type { MaskReads } from '@/features/masks/mask-reads'
import { maskOf } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { canvasToLayer, layerToCanvas } from '@/features/painting/layer-space'
import type { SelectionShape } from '@/features/painting/selection'
import { CarriedMaskSchema } from '@/features/painting/stroke'
import type { CarriedMask, Stroke } from '@/features/painting/stroke'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import type { Size } from '@/features/pipeline/layer-geometry'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import type { Pipeline, PipelineStep } from '@/features/pipeline/pipeline'
import { isPlacedStep } from '@/features/pipeline/placed-step'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

const ONTO_PIXEL_LAYER =
  'Load a mask as the selection of a pixel layer in the same picture.'
const NOT_IN_PICTURE =
  'Load a mask from a step in the same picture as the layer, not inside an embedded document layer.'
const NO_MASK = 'That step has no mask to load.'
const PIN_FIRST =
  'Pin that mask to the canvas to load it as a selection: it follows a layer whose size is only known once it is drawn.'

/** Every step of the picture itself, in order: groups and the steps in them, and embedded document layers, which are pictures of their own, unopened. */
export function samePictureSteps(
  steps: ReadonlyArray<PipelineStep>,
): PipelineStep[] {
  const found: PipelineStep[] = []
  for (const step of steps) {
    found.push(step)
    if (step.kind === PipelineStepKind.Group)
      found.push(...samePictureSteps(step.steps))
  }
  return found
}

/** Where a mask lies: over the canvas, or following a pixel layer, in its own coordinates. */
export type MaskSpace =
  | { kind: 'canvas' }
  | { kind: 'layer'; layer: PixelLayerStep }

const CANVAS_SPACE: MaskSpace = { kind: 'canvas' }

/** A step's mask and where it lies. Refuses a step with no mask, and a mask that follows a layer other than a pixel layer, whose size is known only once it is drawn. */
export function maskAndSpace(step: PipelineStep): {
  mask: Mask
  space: MaskSpace
} {
  if (step.kind === PipelineStepKind.MaskLayer)
    return { mask: step.mask, space: CANVAS_SPACE }
  if (step.mask === undefined) throw new InvalidChangeError(NO_MASK)
  const mask = maskOf(step.mask)
  if (step.mask.pinned || !isPlacedStep(step))
    return { mask, space: CANVAS_SPACE }
  if (!isPixelLayer(step)) throw new InvalidChangeError(PIN_FIRST)
  return { mask, space: { kind: 'layer', layer: step } }
}

/** Where the corners of another layer's own space, the canvas's size, lie on `target`. */
async function layerOnLayer(
  reads: MaskReads,
  canvas: Size,
  source: PixelLayerStep,
  target: PixelLayerStep,
): Promise<Stroke['clip']> {
  const from = await pixelLayerFrame(reads, canvas, source)
  const to = await pixelLayerFrame(reads, canvas, target)
  const corners: Array<[number, number]> = []
  for (const [x, y] of [
    [0, 0],
    [canvas.width, 0],
    [canvas.width, canvas.height],
    [0, canvas.height],
  ] as const) {
    const onTarget = canvasToLayer(layerToCanvas({ x, y }, from), to)
    corners.push([onTarget.x, onTarget.y])
  }
  return cornersOf(corners)
}

/** Where the corners of a layer's own space, the canvas's size, lie on the canvas. */
async function layerOnCanvas(
  reads: MaskReads,
  canvas: Size,
  source: PixelLayerStep,
): Promise<Stroke['clip']> {
  const frame = await pixelLayerFrame(reads, canvas, source)
  const corners: Array<[number, number]> = []
  for (const [x, y] of [
    [0, 0],
    [canvas.width, 0],
    [canvas.width, canvas.height],
    [0, canvas.height],
  ] as const) {
    const point = layerToCanvas({ x, y }, frame)
    corners.push([point.x, point.y])
  }
  return cornersOf(corners)
}

/** Where the corners of space `from` lie in space `to`, or undefined when they are the same space. */
export async function spaceCorners(
  reads: MaskReads,
  canvas: Size,
  from: MaskSpace,
  to: MaskSpace,
): Promise<Stroke['clip'] | undefined> {
  if (from.kind === 'canvas')
    return to.kind === 'canvas'
      ? undefined
      : canvasOnLayer(reads, canvas, to.layer)
  if (to.kind === 'canvas') return layerOnCanvas(reads, canvas, from.layer)
  if (from.layer.id === to.layer.id) return undefined
  return layerOnLayer(reads, canvas, from.layer, to.layer)
}

/** A mask carried whole as a selection shape or a loaded mask, painting's strokes included, lying where `over` says in the space it goes to. */
export async function carriedMask(
  reads: MaskReads,
  canvas: Size,
  mask: Mask,
  over: Stroke['clip'] | undefined,
): Promise<CarriedMask> {
  const painting = await maskPainting(reads, mask.painting)
  const parsed = CarriedMaskSchema.safeParse({
    mask,
    ...(painting === undefined ? {} : { painting }),
    canvas,
    ...(over === undefined ? {} : { over }),
  })
  if (!parsed.success)
    throw new InvalidChangeError(
      writtenIssueMessage(parsed.error, 'That mask cannot be carried.'),
    )
  return parsed.data
}

/** The canvas's size, as a mask's space. */
export function canvasSize(pipeline: Pipeline): Size {
  return { width: pipeline.canvas.width, height: pipeline.canvas.height }
}

/**
 * The selection shape that loads step `stepId`'s mask onto pixel layer
 * `layerId` (Load mask as selection, masks decision 16): the mask whole,
 * greys included, its painting's strokes carried, and, unless it already
 * lies in that layer's own coordinates, where its space lies on the layer
 * now, so it selects exactly what the mask shows. A mask that follows a
 * layer other than a pixel layer has to be pinned first, as that layer's
 * size is known only once it is drawn.
 */
export async function loadedMaskShape(
  reads: MaskReads,
  pipeline: Pipeline,
  stepId: string,
  layerId: string,
): Promise<SelectionShape> {
  const steps = samePictureSteps(pipeline.steps)
  const target = steps.find((step) => step.id === layerId)
  if (target === undefined || !isPixelLayer(target))
    throw new InvalidChangeError(ONTO_PIXEL_LAYER)
  const source = steps.find((step) => step.id === stepId)
  if (source === undefined) throw new InvalidChangeError(NOT_IN_PICTURE)
  const { mask, space } = maskAndSpace(source)
  const canvas = canvasSize(pipeline)
  const over = await spaceCorners(reads, canvas, space, {
    kind: 'layer',
    layer: target,
  })
  return { kind: 'mask', mask: await carriedMask(reads, canvas, mask, over) }
}
