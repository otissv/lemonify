import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'

import {
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_ERASER_SETTINGS,
  DEFAULT_CLONE_SETTINGS,
  DEFAULT_HEAL_SETTINGS,
  DEFAULT_SMUDGE_SETTINGS,
} from './brush-settings'
import { layerFrame } from './layer-space'
import type { StrokeSettings } from './brush-settings'
import { SIMPLIFY_RUN, simplifyPoints } from './simplify-stroke'
import { MAX_STROKE_POINTS, StrokeSchema } from './stroke'
import type { StrokePoint } from './stroke'
import { pointerPressure, StrokeDraft, strokePoint } from './stroke-builder'
import { savedStroke } from './stroke-digest'
import { growthOf } from './stroke-growth'

const CANVAS = { width: 100, height: 80 }
const FRAME = layerFrame(
  CANVAS,
  { width: 50, height: 40 },
  { ...DEFAULT_LAYER_SETTINGS, x: 10 },
)
const ID = '00000000-0000-4000-8000-000000000001'
const PAINT: StrokeSettings = { tool: 'paint', ...DEFAULT_BRUSH_SETTINGS }

/** A draft that has been given the points, in order. */
function draftOf(
  settings: StrokeSettings,
  points: ReadonlyArray<StrokePoint>,
): StrokeDraft {
  const draft = new StrokeDraft(ID, settings)
  for (const point of points) draft.add(point)
  return draft
}

function wavy(length: number): StrokePoint[] {
  return Array.from({ length }, (_, index) => [
    index * 0.7,
    50 + 30 * Math.sin(index / 9) + 4 * Math.sin(index / 2),
    0.6 + 0.4 * Math.sin(index / 23),
  ])
}

describe('making a stroke from the pointer', () => {
  it("uses a pen's pressure only while the brush asks for it, and paints at full size with a mouse", () => {
    expect(
      pointerPressure(
        { pointerType: 'pen', pressure: 0.3 },
        DEFAULT_BRUSH_SETTINGS,
      ),
    ).toBe(0.3)
    expect(
      pointerPressure(
        { pointerType: 'pen', pressure: 0.3 },
        { ...DEFAULT_BRUSH_SETTINGS, pressure: false },
      ),
    ).toBe(1)
    expect(
      pointerPressure(
        { pointerType: 'mouse', pressure: 0.5 },
        DEFAULT_BRUSH_SETTINGS,
      ),
    ).toBe(1)
    expect(
      pointerPressure(
        { pointerType: 'touch', pressure: 0 },
        DEFAULT_BRUSH_SETTINGS,
      ),
    ).toBe(1)
  })

  it("keeps each point in the layer's own coordinates", () => {
    expect(strokePoint({ x: 60, y: 40 }, 0.5, FRAME)).toEqual([50, 40, 0.5])
  })

  it('makes a paint stroke the server accepts, cut to the canvas, from the brush as it is', () => {
    const stroke = draftOf(
      { tool: 'paint', ...DEFAULT_BRUSH_SETTINGS, colour: '#123456' },
      [
        [1, 2, 1],
        [3, 4, 1],
      ],
    ).finished(CANVAS, FRAME)

    expect(StrokeSchema.parse(stroke)).toEqual(stroke)
    expect(stroke).toMatchObject({ tool: 'paint', colour: '#123456', id: ID })
    expect(stroke.clip[0]).toEqual([-10, 0])
  })

  it('makes an eraser stroke without a colour', () => {
    const stroke = draftOf({ tool: 'eraser', ...DEFAULT_ERASER_SETTINGS }, [
      [1, 2, 1],
    ]).finished(CANVAS, FRAME)

    expect(stroke.tool).toBe('eraser')
    expect(stroke).not.toHaveProperty('colour')
  })

  it('makes a smudge stroke with its strength and only the shape it needs', () => {
    const stroke = draftOf(
      { tool: 'smudge', ...DEFAULT_SMUDGE_SETTINGS, strength: 70 },
      [[1, 2, 1]],
    ).finished(CANVAS, FRAME)

    expect(StrokeSchema.parse(stroke)).toEqual(stroke)
    expect(stroke).toMatchObject({
      tool: 'smudge',
      strength: 70,
      brush: {
        size: DEFAULT_SMUDGE_SETTINGS.size,
        hardness: DEFAULT_SMUDGE_SETTINGS.hardness,
        spacing: DEFAULT_SMUDGE_SETTINGS.spacing,
      },
    })
    expect(stroke).not.toHaveProperty('colour')
    expect(stroke.brush).not.toHaveProperty('opacity')
  })

  it.each([
    ['clone', DEFAULT_CLONE_SETTINGS],
    ['heal', DEFAULT_HEAL_SETTINGS],
  ] as const)(
    'makes a %s stroke with the offset it was started with, what it samples, and the full brush',
    (tool, defaults) => {
      const stroke = draftOf(
        { tool, ...defaults, sampling: 'live', offset: { x: -12.5, y: 4 } },
        [[1, 2, 1]],
      ).finished(CANVAS, FRAME)

      expect(StrokeSchema.parse(stroke)).toEqual(stroke)
      expect(stroke).toMatchObject({
        tool,
        offset: [-12.5, 4],
        sampling: 'live',
        brush: {
          size: defaults.size,
          opacity: defaults.opacity,
          flow: defaults.flow,
        },
      })
      expect(stroke).not.toHaveProperty('aligned')
    },
  )

  it('drops points that add nothing, and never sends more points than a stroke may have', () => {
    const straight = Array.from(
      { length: 50 },
      (_, index): StrokePoint => [index, 10, 1],
    )
    const wiggle = Array.from(
      { length: MAX_STROKE_POINTS * 2 },
      (_, index): StrokePoint => [index / 10, (index % 2) * 40, 1],
    )

    expect(
      draftOf(PAINT, straight).finished(CANVAS, FRAME).points,
    ).toHaveLength(2)
    const long = draftOf(PAINT, wiggle)
    expect(long.finished(CANVAS, FRAME).points).toHaveLength(MAX_STROKE_POINTS)
    expect(long.add([1, 1, 1])).toBe(false)
    expect(long.length).toBe(MAX_STROKE_POINTS * 2)
  })
})

describe('a stroke drawn under a selection (painting decision 41)', () => {
  it('keeps the selection the pen went down under, as it is drawn and when it is finished', () => {
    const selection = {
      steps: [
        {
          op: 'shape' as const,
          mode: 'add' as const,
          strength: 100,
          shape: {
            kind: 'rectangle' as const,
            from: [0, 0] as [number, number],
            to: [9, 9] as [number, number],
          },
        },
      ],
    }
    const draft = new StrokeDraft(ID, PAINT, selection)
    draft.add([1, 1, 1])
    draft.add([5, 5, 1])

    expect(draft.saved(CANVAS, FRAME).selection).toEqual(selection)
    expect(draft.finished(CANVAS, FRAME).selection).toEqual(selection)
    expect(StrokeSchema.safeParse(draft.finished(CANVAS, FRAME)).success).toBe(
      true,
    )
    expect(
      new StrokeDraft(ID, PAINT).finished(CANVAS, FRAME),
    ).not.toHaveProperty('selection')
  })
})

describe('a stroke as it is drawn', () => {
  it('is at every move the stroke that would be sent and saved if the pen lifted then', () => {
    const path = wavy(900)
    const draft = new StrokeDraft(ID, PAINT)

    for (const [index, point] of path.entries()) {
      expect(draft.add(point)).toBe(true)
      const finished = draft.finished(CANVAS, FRAME)
      expect(finished.points).toEqual(
        simplifyPoints(path.slice(0, index + 1), PAINT.size),
      )
      expect(draft.saved(CANVAS, FRAME)).toEqual(savedStroke(finished))
      expect(draft.length).toBe(index + 1)
    }
  })

  it('says how its saved stroke grew: one line for every move, and the leading points that stay, the very same ones', () => {
    const path = wavy(2000)
    const draft = draftOf(PAINT, path.slice(0, 1500))
    const before = draft.saved(CANVAS, FRAME)
    const settled = growthOf(before)?.settled ?? 0

    expect(settled).toBeGreaterThan(0)
    for (const point of path.slice(1500)) {
      draft.add(point)
      const after = draft.saved(CANVAS, FRAME)
      const growth = growthOf(after)
      expect(growth?.line).toBe(growthOf(before)?.line)
      expect(growth?.settled).toBeGreaterThanOrEqual(settled)
      expect(after.points[settled - 1]).toBe(before.points[settled - 1])
      expect(after.points.length - (growth?.settled ?? 0)).toBeLessThanOrEqual(
        2 * SIMPLIFY_RUN + 2,
      )
    }
    expect(growthOf(draft.finished(CANVAS, FRAME))).toBeUndefined()
  })

  it('has another line than any other stroke', () => {
    const one = draftOf(PAINT, wavy(600)).saved(CANVAS, FRAME)
    const other = draftOf(PAINT, wavy(600)).saved(CANVAS, FRAME)

    expect(growthOf(one)?.line).toBeDefined()
    expect(growthOf(one)?.line).not.toBe(growthOf(other)?.line)
  })

  it('says nothing of how it grew once it has more points than may be sent, when the points sent are spread along it anew at every move', () => {
    const wiggle = Array.from(
      { length: MAX_STROKE_POINTS + 2000 },
      (_, index): StrokePoint => [index / 10, (index % 2) * 40, 1],
    )
    const draft = draftOf(PAINT, wiggle.slice(0, MAX_STROKE_POINTS - 1))
    expect(growthOf(draft.saved(CANVAS, FRAME))).toBeDefined()

    for (const point of wiggle.slice(MAX_STROKE_POINTS - 1)) draft.add(point)
    const finished = draft.finished(CANVAS, FRAME)
    const saved = draft.saved(CANVAS, FRAME)

    expect(finished.points).toHaveLength(MAX_STROKE_POINTS)
    expect(saved).toEqual(savedStroke(finished))
    expect(growthOf(saved)).toBeUndefined()
    draft.add([5000, 5, 1])
    expect(draft.saved(CANVAS, FRAME)).toEqual(
      savedStroke(draft.finished(CANVAS, FRAME)),
    )
  })

  it('takes each move of a long stroke in moments, however long the stroke is', () => {
    const path = wavy(MAX_STROKE_POINTS)
    const draft = draftOf(PAINT, path.slice(0, 15_000))
    draft.saved(CANVAS, FRAME)
    const moves = path.slice(15_000)
    const inARun = 500
    let fastestMs = Number.POSITIVE_INFINITY

    // The fastest run is the one the other tests took least of the CPU from.
    for (let from = 0; from < moves.length; from += inARun) {
      const run = moves.slice(from, from + inARun)
      const started = performance.now()
      for (const point of run) {
        draft.add(point)
        draft.saved(CANVAS, FRAME)
      }
      fastestMs = Math.min(
        fastestMs,
        (performance.now() - started) / run.length,
      )
    }

    expect(fastestMs * moves.length).toBeLessThan(1500)
  })
})
