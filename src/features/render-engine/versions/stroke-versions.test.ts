import { describe, expect, it } from 'vitest'

import type { Stroke } from '@/features/painting/stroke'
import {
  StrokeReach,
  SurfaceGrowth,
} from '@/features/render-engine/browser-version'
import { StrokeDrawKind } from '@/features/render-engine/stroke-draws'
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

const SCALE = { x: 2, y: 1 }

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
