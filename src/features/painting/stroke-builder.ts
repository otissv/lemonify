import type {
  StrokeSettings,
  StrokeToolSettings,
} from '@/features/painting/brush-settings'
import { smudgeBrush, strokeBrush } from '@/features/painting/brush-settings'
import { canvasClip, canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import { simplifyPoints } from '@/features/painting/simplify-stroke'
import {
  MAX_STROKE_COORDINATE,
  MAX_STROKE_POINTS,
} from '@/features/painting/stroke'
import type { Stroke, StrokePoint } from '@/features/painting/stroke'
import type { Size } from '@/features/pipeline/layer-geometry'

const FULL_PRESSURE = 1

/** The pressure a point is drawn with: the pen's, when the tool follows it; full for a mouse or a finger, which report none worth using. */
export function pointerPressure(
  pointer: { pointerType: string; pressure: number },
  settings: Pick<StrokeToolSettings, 'pressure'>,
): number {
  if (!settings.pressure || pointer.pointerType !== 'pen') return FULL_PRESSURE
  return Math.min(FULL_PRESSURE, Math.max(0, pointer.pressure))
}

function bounded(value: number): number {
  return Math.min(
    MAX_STROKE_COORDINATE,
    Math.max(-MAX_STROKE_COORDINATE, value),
  )
}

/** A point of a stroke made at `canvasPoint`, in the layer's own coordinates. */
export function strokePoint(
  canvasPoint: Vector,
  pressure: number,
  frame: LayerFrame,
): StrokePoint {
  const at = canvasToLayer(canvasPoint, frame)
  return [bounded(at.x), bounded(at.y), pressure]
}

/** At most `MAX_STROKE_POINTS` of the points, spread evenly along the stroke, the last always kept. */
function capped(points: ReadonlyArray<StrokePoint>): StrokePoint[] {
  if (points.length <= MAX_STROKE_POINTS) return [...points]
  const kept: StrokePoint[] = []
  const step = (points.length - 1) / (MAX_STROKE_POINTS - 1)
  for (let index = 0; index < MAX_STROKE_POINTS; index += 1) {
    const point = points[Math.round(index * step)]
    if (point !== undefined) kept.push(point)
  }
  return kept
}

interface FinishedStrokeInput {
  id: string
  settings: StrokeSettings
  points: ReadonlyArray<StrokePoint>
  /** The canvas the layer is drawn on, which cuts the stroke off (decision 3 of the painting to-do). */
  canvas: Size
  frame: LayerFrame
}

/** The canvas's corners in the layer's coordinates, which a stroke made now is cut to. */
function clipNow(canvas: Size, frame: LayerFrame): Stroke['clip'] {
  const [a, b, c, d] = canvasClip(canvas, frame)
  if (
    a === undefined ||
    b === undefined ||
    c === undefined ||
    d === undefined
  ) {
    throw new RangeError('A canvas has four corners.')
  }
  return [a, b, c, d]
}

/** The stroke to save once the pen lifts: its points simplified, the tool's settings as they are now, cut to the canvas. */
export function finishedStroke({
  id,
  settings,
  points,
  canvas,
  frame,
}: FinishedStrokeInput): Stroke {
  const common = {
    id,
    points: capped(simplifyPoints(points, settings.size)),
    clip: clipNow(canvas, frame),
  }
  switch (settings.tool) {
    case 'paint':
      return {
        tool: 'paint',
        colour: settings.colour,
        brush: strokeBrush(settings),
        ...common,
      }
    case 'eraser':
      return { tool: 'eraser', brush: strokeBrush(settings), ...common }
    case 'smudge':
      return {
        tool: 'smudge',
        strength: settings.strength,
        brush: smudgeBrush(settings),
        ...common,
      }
  }
}
