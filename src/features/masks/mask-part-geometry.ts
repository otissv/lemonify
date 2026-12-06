import type { MaskGradient, MaskStep } from '@/features/masks/mask'
import type { MaskPartSettings } from '@/features/masks/mask-tool-settings'
import type { Box } from '@/features/overlay/box-geometry'
import { canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import type { SelectionShape } from '@/features/painting/selection'
import { shapeCorners } from '@/features/painting/shapes'
import { FULL_STRENGTH } from '@/features/painting/selection-modes'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { isWholeTurn } from '@/lib/angle'

type Place = [number, number]

/** A point of the canvas in the mask's own coordinates. */
function maskPlace(at: Vector, frame: LayerFrame): Place {
  const placed = canvasToLayer(at, frame)
  return [placed.x, placed.y]
}

/** Whether the mask's coordinates are the canvas's turned by a quarter turn or not at all, so a box on the canvas is still a box on the mask. */
function squareOn(frame: LayerFrame): boolean {
  return isWholeTurn(frame.rotation) && frame.rotation % 180 === 0
}

function lassoOf(
  corners: ReadonlyArray<Place>,
  frame: LayerFrame,
): SelectionShape {
  const points: Place[] = []
  for (const [x, y] of corners) points.push(maskPlace({ x, y }, frame))
  return { kind: 'lasso', points }
}

/**
 * The shape a box drawn on the canvas makes on a mask (masks decision 18), in
 * the mask's own coordinates: a rectangle, or the ellipse inside it. On a mask
 * that follows a turned layer the box is no longer square to the mask, so it
 * is kept as the outline it makes there.
 */
export function boxShape(
  kind: 'rectangle' | 'ellipse',
  box: Box,
  frame: LayerFrame,
): SelectionShape {
  const right = box.left + box.width
  const bottom = box.top + box.height
  const centre: Place = [box.left + box.width / 2, box.top + box.height / 2]
  const radii: Place = [box.width / 2, box.height / 2]
  if (!squareOn(frame)) {
    const corners =
      kind === 'rectangle'
        ? shapeCorners({ kind, from: [box.left, box.top], to: [right, bottom] })
        : shapeCorners({ kind, centre, radii })
    return lassoOf(corners, frame)
  }
  const from = maskPlace({ x: box.left, y: box.top }, frame)
  const to = maskPlace({ x: right, y: bottom }, frame)
  if (kind === 'rectangle') return { kind, from, to }
  return {
    kind,
    centre: maskPlace({ x: centre[0], y: centre[1] }, frame),
    radii: [Math.abs(to[0] - from[0]) / 2, Math.abs(to[1] - from[1]) / 2],
  }
}

/** A polygon clicked corner by corner on the canvas, as a closed outline on the mask. */
export function polygonShape(
  corners: ReadonlyArray<Vector>,
  frame: LayerFrame,
): SelectionShape {
  const places: Place[] = []
  for (const { x, y } of corners) places.push([x, y])
  return lassoOf(places, frame)
}

/** A gradient dragged on the canvas, from where it shows fully to where it shows not at all, on the mask. */
export function gradientOf(
  type: MaskGradient['type'],
  from: Vector,
  to: Vector,
  frame: LayerFrame,
): MaskGradient {
  return { type, from: maskPlace(from, frame), to: maskPlace(to, frame) }
}

/** A library image added to a mask's list (masks decision 12): by its brightness, placed as a new layer is, joined fully; its channel and placement are edited in the mask's options after. */
export function imagePart(sourceId: string): MaskStep {
  const { fit, anchor, x, y, scale, rotation } = DEFAULT_LAYER_SETTINGS
  return {
    op: 'image',
    mode: 'add',
    strength: FULL_STRENGTH,
    image: {
      sourceId,
      channel: 'brightness',
      fit,
      anchor,
      x,
      y,
      scale,
      rotation,
    },
  }
}

/** A shape drawn on a mask as a part of its list, joined and as strong as the tool's settings say. */
export function shapePart(
  shape: SelectionShape,
  { mode, strength }: MaskPartSettings,
): MaskStep {
  return { op: 'shape', mode, strength, shape }
}

/** A gradient drawn on a mask as a part of its list. */
export function gradientPart(
  gradient: MaskGradient,
  { mode, strength }: MaskPartSettings,
): MaskStep {
  return { op: 'gradient', mode, strength, gradient }
}
