import { describe, expect, it } from 'vitest'

import type { Stroke, StrokePoint } from '@/features/painting/stroke'
import { markGrowth } from '@/features/painting/stroke-growth'
import {
  StrokeReach,
  SurfaceGrowth,
} from '@/features/render-engine/browser-version'
import {
  dabsBetween,
  StrokeDrawKind,
} from '@/features/render-engine/stroke-draws'
import type { StrokeDraw } from '@/features/render-engine/stroke-draws'
import {
  CLONE_VERSION,
  HEAL_VERSION,
} from '@/features/render-engine/versions/sampled-versions'
import {
  ERASER_VERSION,
  PAINT_VERSION,
  SMUDGE_VERSION,
} from '@/features/render-engine/versions/stroke-versions'

const CLIP: Stroke['clip'] = [
  [0, 0],
  [100, 0],
  [100, 80],
  [0, 80],
]

const PAINT: Stroke = {
  tool: 'paint',
  id: '00000000-0000-4000-8000-000000000001',
  colour: '#ff8000',
  brush: { size: 10, hardness: 50, opacity: 60, flow: 40, spacing: 100 },
  points: [
    [10.123, 20, 1],
    [30.123, 20, 1],
  ],
  clip: CLIP,
}

const ERASER: Stroke = {
  tool: 'eraser',
  id: '00000000-0000-4000-8000-000000000002',
  brush: PAINT.brush,
  points: PAINT.points,
  clip: CLIP,
}

const SMUDGE: Stroke = {
  tool: 'smudge',
  id: '00000000-0000-4000-8000-000000000003',
  strength: 75,
  brush: { size: 10, hardness: 50, spacing: 100 },
  points: [
    [10.4, 20, 1],
    [30.4, 20, 1],
  ],
  clip: CLIP,
}

const CLONE: Stroke = {
  tool: 'clone',
  id: '00000000-0000-4000-8000-000000000004',
  brush: { size: 10, hardness: 50, opacity: 60, flow: 40, spacing: 100 },
  offset: [-7.4, 3],
  sampling: 'before',
  points: [
    [20, 20, 1],
    [30, 20, 1],
  ],
  clip: CLIP,
}

const HEAL: Stroke = { ...CLONE, tool: 'heal', sampling: 'live' }

const SCALE = { x: 2, y: 1 }

/** A draw with its settled dabs and the rest after them as one list, as a stroke drawn on its own carries them. */
function joined(draw: StrokeDraw | undefined): StrokeDraw | undefined {
  if (draw?.kind !== StrokeDrawKind.Lay) return draw
  const { rest: _rest, ...settled } = draw
  return { ...settled, dabs: dabsBetween(draw, 0) }
}

describe('the paint and eraser versions', () => {
  it('grow the painting for paint, never for the eraser, and draw each region on its own', () => {
    expect(PAINT_VERSION).toMatchObject({
      growth: SurfaceGrowth.Always,
      reach: StrokeReach.Local,
    })
    expect(ERASER_VERSION).toMatchObject({
      growth: SurfaceGrowth.Never,
      reach: StrokeReach.Local,
    })
  })

  it('reach the pixels the stroke can touch at the scale, as the server boxes them', () => {
    expect(PAINT_VERSION.box(PAINT, SCALE)).toEqual({
      left: 10,
      top: 15,
      right: 71,
      bottom: 25,
    })
    expect(
      PAINT_VERSION.workArea(PAINT, SCALE, {
        left: 0,
        top: 0,
        right: 40,
        bottom: 18,
      }),
    ).toEqual({ left: 10, top: 15, right: 40, bottom: 18 })
  })

  it('draw the dabs where the SVG puts them, in the pixels of the part drawn, with the brush as shares', () => {
    const draw = PAINT_VERSION.draw(PAINT, {
      scale: SCALE,
      area: { left: 4, top: 10, right: 104, bottom: 40 },
      surface: { left: 0, top: 0, right: 200, bottom: 80 },
    })
    expect(draw).toMatchObject({
      kind: StrokeDrawKind.Lay,
      erase: false,
      colour: [1, 128 / 255, 0],
      hardness: 0.5,
      flow: 0.4,
      opacity: 0.6,
      clip: [-4, -10, 196, -10, 196, 70, -4, 70],
    })
    expect(Array.from(draw?.dabs ?? [])).toEqual(
      [
        10.12 * 2 - 4,
        10,
        10,
        5,
        20.12 * 2 - 4,
        10,
        10,
        5,
        30.12 * 2 - 4,
        10,
        10,
        5,
      ].map(Math.fround),
    )
  })

  it('leave out the dabs that do not reach the part drawn, and draw nothing where none does', () => {
    const place = {
      scale: SCALE,
      area: { left: 50, top: 0, right: 80, bottom: 40 },
      surface: { left: 0, top: 0, right: 200, bottom: 80 },
    }
    expect(Array.from(PAINT_VERSION.draw(PAINT, place)?.dabs ?? [])).toEqual(
      [20.12 * 2 - 50, 20, 10, 5, 30.12 * 2 - 50, 20, 10, 5].map(Math.fround),
    )
    expect(
      PAINT_VERSION.draw(PAINT, {
        ...place,
        area: { left: 90, top: 0, right: 99, bottom: 9 },
      }),
    ).toBeUndefined()
  })

  it('erase with the same dabs, in black', () => {
    const draw = ERASER_VERSION.draw(ERASER, {
      scale: SCALE,
      area: { left: 0, top: 0, right: 100, bottom: 40 },
      surface: { left: 0, top: 0, right: 100, bottom: 40 },
    })
    expect(draw).toMatchObject({
      kind: StrokeDrawKind.Lay,
      erase: true,
      colour: [0, 0, 0],
    })
  })
})

describe('a paint stroke as it is drawn', () => {
  const path: StrokePoint[] = Array.from({ length: 700 }, (_, index) => [
    10 + ((index * 0.9) % 90),
    10 + 60 * Math.abs(Math.sin(index / 40)),
    0.6 + 0.4 * Math.sin(index / 23),
  ])
  const brush = { ...PAINT.brush, spacing: 25 }
  const near = {
    scale: SCALE,
    area: { left: 0, top: 0, right: 100, bottom: 40 },
    surface: { left: 0, top: 0, right: 200, bottom: 80 },
  }
  const far = {
    scale: SCALE,
    area: { left: 100, top: 30, right: 200, bottom: 80 },
    surface: { left: 0, top: 0, right: 200, bottom: 80 },
  }
  const small = {
    scale: { x: 0.25, y: 0.25 },
    area: { left: 0, top: 0, right: 25, bottom: 20 },
    surface: { left: 0, top: 0, right: 25, bottom: 20 },
  }

  function alone(count: number): Stroke {
    return { ...PAINT, brush, points: path.slice(0, count) }
  }

  /** The stroke after `count` points, said to have grown on `line` with all but its last points settled. */
  function grown(line: object, count: number): Stroke {
    const stroke = alone(count)
    markGrowth(stroke, { line, settled: Math.max(0, count - 30) })
    return stroke
  }

  it('draws at every move, on every part, the dabs the same stroke draws on its own', () => {
    const line = {}

    for (let count = 1; count <= path.length; count += 1) {
      const growing = grown(line, count)
      for (const place of [near, far, small]) {
        expect(joined(PAINT_VERSION.draw(growing, place))).toEqual(
          PAINT_VERSION.draw(alone(count), place),
        )
      }
      expect(PAINT_VERSION.box(growing, SCALE)).toEqual(
        PAINT_VERSION.box(alone(count), SCALE),
      )
    }
  })

  it('draws a part it reaches late with every dab that lies in it, and erases as it paints', () => {
    const line = {}
    const erasing = (count: number): Stroke => ({
      ...ERASER,
      brush,
      points: path.slice(0, count),
    })
    for (let count = 1; count < 500; count += 1) {
      const growing = erasing(count)
      markGrowth(growing, { line, settled: Math.max(0, count - 30) })
      ERASER_VERSION.draw(growing, near)
    }
    const growing = erasing(500)
    markGrowth(growing, { line, settled: 470 })

    expect(joined(ERASER_VERSION.draw(growing, far))).toEqual(
      ERASER_VERSION.draw(erasing(500), far),
    )
    expect(joined(ERASER_VERSION.draw(growing, near))).toEqual(
      ERASER_VERSION.draw(erasing(500), near),
    )
  })

  it('draws a change after a later one has been drawn with the dabs of its own points', () => {
    const line = {}
    const earlier = grown(line, 300)
    PAINT_VERSION.draw(earlier, near)
    PAINT_VERSION.draw(grown(line, 500), near)
    PAINT_VERSION.draw(grown(line, 500), far)

    expect(joined(PAINT_VERSION.draw(earlier, far))).toEqual(
      PAINT_VERSION.draw(alone(300), far),
    )
    expect(joined(PAINT_VERSION.draw(earlier, small))).toEqual(
      PAINT_VERSION.draw(alone(300), small),
    )
    expect(PAINT_VERSION.box(earlier, SCALE)).toEqual(
      PAINT_VERSION.box(alone(300), SCALE),
    )
    expect(joined(PAINT_VERSION.draw(grown(line, 501), far))).toEqual(
      PAINT_VERSION.draw(alone(501), far),
    )
  })

  it('draws the whole stroke again when it has other points, or another brush, than it had', () => {
    const line = {}
    for (let count = 1; count < 400; count += 9) {
      PAINT_VERSION.draw(grown(line, count), near)
    }
    const moved: Stroke = {
      ...alone(400),
      points: path.slice(0, 400).map(([x, y, p]): StrokePoint => [x + 3, y, p]),
    }
    const movedGrowing: Stroke = { ...moved }
    markGrowth(movedGrowing, { line, settled: 395 })
    const wider: Stroke = { ...alone(420), brush: { ...brush, size: 24 } }
    const widerGrowing: Stroke = { ...wider }
    markGrowth(widerGrowing, { line, settled: 400 })

    expect(joined(PAINT_VERSION.draw(movedGrowing, near))).toEqual(
      PAINT_VERSION.draw(moved, near),
    )
    expect(joined(PAINT_VERSION.draw(widerGrowing, near))).toEqual(
      PAINT_VERSION.draw(wider, near),
    )
  })

  it('draws each move of a long stroke in moments, however long the stroke is', () => {
    const long: StrokePoint[] = Array.from({ length: 20_000 }, (_, index) => [
      10 + ((index * 0.9) % 90),
      10 + 60 * Math.abs(Math.sin(index / 400)),
      1,
    ])
    const line = {}
    const at = (count: number): Stroke => {
      const stroke: Stroke = { ...PAINT, brush, points: long.slice(0, count) }
      markGrowth(stroke, { line, settled: count - 30 })
      return stroke
    }
    PAINT_VERSION.draw(at(19_000), near)
    const started = performance.now()

    for (let count = 19_001; count <= long.length; count += 1) {
      const stroke = at(count)
      PAINT_VERSION.box(stroke, SCALE)
      PAINT_VERSION.draw(stroke, near)
    }

    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('the smudge version', () => {
  const SURFACE = { left: -3, top: 2, right: 90, bottom: 60 }

  it('grows the painting only where it meets paint, and is drawn over the whole part it works on', () => {
    expect(SMUDGE_VERSION).toMatchObject({
      growth: SurfaceGrowth.WhereItMeets,
      reach: StrokeReach.Along,
    })
  })

  it('works on the pixels its dabs reach, the first as far as the brush reaches, on the painting', () => {
    expect(SMUDGE_VERSION.workArea(SMUDGE, SCALE, SURFACE)).toEqual({
      left: 11,
      top: 15,
      right: 72,
      bottom: 26,
    })
    expect(
      SMUDGE_VERSION.workArea(SMUDGE, SCALE, {
        left: 0,
        top: 0,
        right: 30,
        bottom: 18,
      }),
    ).toEqual({ left: 11, top: 15, right: 30, bottom: 18 })
  })

  it('places its dabs on whole pixels of the painting, as the server does, in the pixels of the part drawn', () => {
    const area = { left: 11, top: 15, right: 72, bottom: 26 }
    const draw = SMUDGE_VERSION.draw(SMUDGE, {
      scale: SCALE,
      area,
      surface: SURFACE,
    })
    expect(draw).toMatchObject({
      kind: StrokeDrawKind.Smudge,
      keep: 0.75,
      hardness: 0.5,
      reach: [10, 5],
      painting: { left: -14, top: -13, right: 79, bottom: 45 },
      clip: [-11, -15, 189, -15, 189, 65, -11, 65],
    })
    expect(Array.from(draw?.dabs ?? []).slice(0, 8)).toEqual([
      10, 5, 10, 5, 30, 5, 10, 5,
    ])
  })

  it('does nothing with fewer than two dabs', () => {
    const still: Stroke = { ...SMUDGE, points: [[10, 20, 1]] }
    expect(SMUDGE_VERSION.workArea(still, SCALE, SURFACE)).toBeUndefined()
  })
})

describe('the clone and heal versions', () => {
  const SURFACE = { left: 0, top: 0, right: 200, bottom: 80 }
  const AREA = { left: 14, top: 14, right: 71, bottom: 29 }

  it.each([
    ['clone', CLONE_VERSION, CLONE],
    ['heal', HEAL_VERSION, HEAL],
  ] as const)(
    'grow the painting where the %s copies from, and draw over the whole part it works on',
    (_tool, version, stroke) => {
      expect(version).toMatchObject({
        growth: SurfaceGrowth.WhereItCopiesFrom,
        reach: StrokeReach.Along,
      })
      expect(
        version.growth === SurfaceGrowth.WhereItCopiesFrom &&
          version.source(stroke, SCALE),
      ).toEqual({ left: 15, top: 18, right: 55, bottom: 28 })
    },
  )

  it('work on what the brush covers and its source, a pixel round both, on the painting', () => {
    expect(CLONE_VERSION.workArea(CLONE, SCALE, SURFACE)).toEqual(AREA)
    expect(
      CLONE_VERSION.workArea(CLONE, SCALE, {
        left: 20,
        top: 0,
        right: 200,
        bottom: 80,
      }),
    ).toEqual({ ...AREA, left: 20 })
  })

  it('copy at the offset in whole pixels, with the brush as shares, in the pixels of the part drawn', () => {
    const draw = CLONE_VERSION.draw(CLONE, {
      scale: SCALE,
      area: AREA,
      surface: SURFACE,
    })
    expect(draw).toMatchObject({
      kind: StrokeDrawKind.Clone,
      live: false,
      offset: [-15, 3],
      hardness: 0.5,
      flow: 0.4,
      opacity: 0.6,
      box: { left: 16, top: 1, right: 56, bottom: 11 },
      clip: [-14, -14, 186, -14, 186, 66, -14, 66],
      liveClip: [-14, -14, 186, -14, 186, 66, -14, 66],
    })
    expect(Array.from(draw?.dabs ?? [])).toEqual([26, 6, 10, 5, 46, 6, 10, 5])
    expect(
      draw?.kind === StrokeDrawKind.Clone && draw.cover.length,
    ).toBeGreaterThan(0)
  })

  it('heal over the brush box with a margin, sampling live when the stroke does', () => {
    const draw = HEAL_VERSION.draw(HEAL, {
      scale: SCALE,
      area: AREA,
      surface: SURFACE,
    })
    expect(draw).toMatchObject({
      kind: StrokeDrawKind.Heal,
      live: true,
      area: { left: 15, top: 0, right: 57, bottom: 12 },
      step: 1,
    })
  })

  it('copy nothing when the brush misses the painting', () => {
    const away: Stroke = { ...CLONE, points: [[500, 500, 1]] }
    expect(CLONE_VERSION.workArea(away, SCALE, SURFACE)).toBeUndefined()
  })
})

describe('drawing a stroke again', () => {
  const place = {
    scale: SCALE,
    area: { left: 0, top: 0, right: 100, bottom: 80 },
    surface: { left: 0, top: 0, right: 200, bottom: 80 },
  }

  it.each([
    ['paint', PAINT_VERSION, PAINT],
    ['eraser', ERASER_VERSION, ERASER],
    ['smudge', SMUDGE_VERSION, SMUDGE],
    ['clone', CLONE_VERSION, CLONE],
    ['heal', HEAL_VERSION, HEAL],
  ] as const)(
    'works a %s stroke out once for each place, since a saved stroke is drawn again on every pointer move',
    (_tool, version, stroke) => {
      const first = version.draw(stroke, place)
      expect(first).toBeDefined()
      expect(version.draw(stroke, { ...place })).toBe(first)
      const elsewhere = version.draw(stroke, {
        ...place,
        area: { left: 10, top: 0, right: 110, bottom: 80 },
      })
      expect(elsewhere).not.toBe(first)
      expect(elsewhere).toBeDefined()
    },
  )

  it("works a smudge's area out once for each scale and surface", () => {
    const area = SMUDGE_VERSION.workArea(SMUDGE, SCALE, place.surface)
    expect(
      SMUDGE_VERSION.workArea(SMUDGE, { ...SCALE }, { ...place.surface }),
    ).toBe(area)
  })
})
