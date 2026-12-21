import type { Selection } from '@/features/painting/selection'
import { MAX_STROKE_COORDINATE } from '@/features/painting/stroke-limits'
import type {
  StrokeSettings,
  StrokeToolSettings,
} from '@/features/painting/brush-settings'
import { smudgeBrush, strokeBrush } from '@/features/painting/brush-settings'
import { canvasClip, canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import { GrowingSimplifier } from '@/features/painting/simplify-stroke'
import type { SimplifiedPoints } from '@/features/painting/simplify-stroke'
import { MAX_STROKE_POINTS } from '@/features/painting/stroke'
import type {
  BrushStroke,
  Stroke,
  StrokePoint,
} from '@/features/painting/stroke'
import { markGrowth } from '@/features/painting/stroke-growth'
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

/** `MAX_STROKE_POINTS` of the points, spread evenly along the stroke, the last always kept. */
function spread(points: ReadonlyArray<StrokePoint>): StrokePoint[] {
  const kept: StrokePoint[] = []
  const step = (points.length - 1) / (MAX_STROKE_POINTS - 1)
  for (let index = 0; index < MAX_STROKE_POINTS; index += 1) {
    const point = points[Math.round(index * step)]
    if (point !== undefined) kept.push(point)
  }
  return kept
}

/** The canvas's corners in the layer's coordinates, which a stroke made now is cut to. */
export function clipNow(canvas: Size, frame: LayerFrame): Stroke['clip'] {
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

/** The most points a stroke takes from the pointer: twice what may be sent, since simplifying drops many. */
const MAX_DRAFT_POINTS = MAX_STROKE_POINTS * 2

/**
 * A stroke as it is drawn, from the pen going down to it lifting: it takes
 * the pointer's points and gives the stroke to send once the pen lifts, and
 * the stroke as it will be saved, which the engine draws at every move.
 *
 * Both are simplified as the stroke grows (`GrowingSimplifier`), so a move
 * of the pen works only on the stroke's last points, however long it is,
 * and the saved stroke says how it grew (`stroke-growth.ts`) so what draws
 * it can do the same (decision 43 of the browser preview to-do). A stroke
 * with more points than may be sent has them spread along it anew at every
 * move, so nothing of it stays and nothing is said of how it grew.
 */
export class StrokeDraft {
  readonly #line = {}
  readonly #points: StrokePoint[] = []
  readonly #sent: GrowingSimplifier
  readonly #saved: GrowingSimplifier

  /** `selection`: the layer's selection when the pen went down, which every stroke drawn keeps (painting decision 41). */
  constructor(
    readonly id: string,
    readonly settings: StrokeSettings,
    readonly selection?: Selection,
  ) {
    this.#sent = new GrowingSimplifier(settings.size)
    this.#saved = new GrowingSimplifier(settings.size)
  }

  /** How many points the pointer has given. */
  get length(): number {
    return this.#points.length
  }

  /** Takes a point from the pointer; false once the stroke has as many as it takes. */
  add(point: StrokePoint): boolean {
    if (this.#points.length >= MAX_DRAFT_POINTS) return false
    this.#points.push(point)
    return true
  }

  /** The stroke to send once the pen lifts: its points simplified, the tool's settings as they are now, cut to the canvas (decision 3 of the painting to-do). */
  finished(canvas: Size, frame: LayerFrame): BrushStroke {
    return this.#stroke(this.#sentPoints().points, canvas, frame)
  }

  /** The stroke as it will be saved if the pen lifts now: the stroke to send, simplified as saving simplifies it (`savedStroke`). */
  saved(canvas: Size, frame: LayerFrame): BrushStroke {
    const sent = this.#sentPoints()
    const { points, settled } = this.#saved.simplify(sent.points, sent.settled)
    const stroke = this.#stroke(points, canvas, frame)
    if (sent.points.length < MAX_STROKE_POINTS) {
      markGrowth(stroke, { line: this.#line, settled })
    }
    return stroke
  }

  #sentPoints(): SimplifiedPoints {
    const simplified = this.#sent.simplify(this.#points, this.#points.length)
    if (simplified.points.length <= MAX_STROKE_POINTS) return simplified
    return { points: spread(simplified.points), settled: 0 }
  }

  #stroke(points: StrokePoint[], canvas: Size, frame: LayerFrame): BrushStroke {
    const { settings } = this
    const common = {
      id: this.id,
      points,
      clip: clipNow(canvas, frame),
      ...(this.selection === undefined ? {} : { selection: this.selection }),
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
      case 'clone':
      case 'heal': {
        const sampled = {
          brush: strokeBrush(settings),
          offset: [settings.offset.x, settings.offset.y] satisfies [
            number,
            number,
          ],
          sampling: settings.sampling,
          ...common,
        }
        return settings.tool === 'clone'
          ? { tool: 'clone', ...sampled }
          : { tool: 'heal', ...sampled }
      }
    }
  }
}
