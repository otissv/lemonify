import { describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type { PlanScale } from '@/features/pipeline/plan/plan-steps'
import type {
  BrowserVersion,
  DrawContext,
} from '@/features/render-engine/browser-version'
import { SEE_THROUGH } from '@/features/render-engine/pictures/fill-picture'
import type { FillColour } from '@/features/render-engine/pictures/fill-picture'
import {
  levelSize,
  wholeArea,
} from '@/features/render-engine/pictures/level-picture'
import type { LevelPicture } from '@/features/render-engine/pictures/level-picture'
import { movedPicture } from '@/features/render-engine/pictures/moved-picture'
import type { Move } from '@/features/render-engine/pictures/moved-picture'
import {
  resampledPicture,
  resizedPicture,
} from '@/features/render-engine/pictures/resized-picture'
import {
  rotatedPicture,
  turnedSize,
} from '@/features/render-engine/pictures/rotated-picture'
import { ColourEncoding, ExtendMode } from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { recordingPicture } from '@/features/render-engine/testing/recording-picture'
import {
  AI_STAND_IN_VERSION,
  SHARP_GEOMETRY_VERSIONS,
} from '@/features/render-engine/versions/sharp/geometry-versions'

const FULL = { width: 200, height: 150 }
const BLACK = [0, 0, 0, 1] as const

function pictureAt(level: number): LevelPicture {
  return recordingPicture(`picture@${level}`, levelSize(FULL, level), FULL)
}

function contextAt(level: number): DrawContext & { asked: number[] } {
  const asked: number[] = []
  return {
    asked,
    level,
    image() {
      throw new Error('A geometry step reads no image.')
    },
    picture() {
      throw new Error('A geometry step draws no picture of its own.')
    },
    lut: () => {
      throw new Error('No LUT is read.')
    },
    maskImage(): never {
      throw new Error('This step reads no mask image.')
    },
    before(at) {
      asked.push(at)
      return pictureAt(at)
    },
  }
}

function versionOf(op: string): BrowserVersion {
  const version =
    SHARP_GEOMETRY_VERSIONS[op as keyof typeof SHARP_GEOMETRY_VERSIONS]
  if (version === undefined) throw new Error(`No browser version of ${op}.`)
  return version
}

function draw(
  op: string,
  options: SharpStep['options'],
  level = 0,
  context = contextAt(level),
): LevelPicture {
  const step = createSharpStep(op, options)
  const version = versionOf(op)
  const browserStep: BrowserStep = { stepId: step.id, step, version }
  return version.draw(browserStep, pictureAt(level), context)
}

function accepts(
  op: string,
  options: SharpStep['options'],
): boolean | undefined {
  return versionOf(op).accepts?.(createSharpStep(op, options))
}

function nodesOf(picture: LevelPicture): unknown {
  return {
    size: picture.size,
    drawn: picture.drawn,
    region: picture.region(wholeArea(picture.drawn)),
  }
}

function moved(level: number, changes: Partial<Move>): LevelPicture {
  return movedPicture(pictureAt(level), {
    size: FULL,
    drawn: levelSize(FULL, level),
    at: { left: 0, top: 0 },
    turns: 0,
    flip: false,
    flop: false,
    extend: ExtendMode.Background,
    background: SEE_THROUGH,
    ...changes,
  })
}

describe('Sharp geometry steps in the browser (section 6 of the browser preview to-do)', () => {
  it.each([
    { op: 'flip', move: { flip: true } },
    { op: 'flop', move: { flop: true } },
  ])('$op moves whole pixels, at any level', ({ op, move }) => {
    for (const level of [0, 2]) {
      expect(nodesOf(draw(op, {}, level))).toEqual(nodesOf(moved(level, move)))
    }
  })

  it.each([
    { angle: 90, turns: 1 as const },
    { angle: -90, turns: 3 as const },
    { angle: 180, turns: 2 as const },
    { angle: 450, turns: 1 as const },
  ])(
    'rotate by $angle moves whole pixels, its sides swapped for an odd number of quarters',
    ({ angle, turns }) => {
      const size =
        turns === 2 ? FULL : { width: FULL.height, height: FULL.width }
      expect(nodesOf(draw('rotate', { angle }, 1))).toEqual(
        nodesOf(moved(1, { size, drawn: levelSize(size, 1), turns })),
      )
    },
  )

  it.each<{ op: string; options: SharpStep['options'] }>([
    { op: 'flip', options: { enabled: false } },
    { op: 'flop', options: { enabled: false } },
    { op: 'rotate', options: { angle: 360 } },
    { op: 'rotate', options: {} },
    { op: 'extend', options: { left: 0 } },
  ])(
    'leaves the picture as it is for $op with $options, as Sharp does',
    ({ op, options }) => {
      const input = pictureAt(0)
      const step = createSharpStep(op, options)
      const version = versionOf(op)
      expect(
        version.draw({ stepId: step.id, step, version }, input, contextAt(0)),
      ).toBe(input)
    },
  )

  it('turns any other angle as libvips does, on the background, black unless given', () => {
    const turned = draw('rotate', { angle: 30 })
    const expected = rotatedPicture(
      pictureAt(0),
      30,
      ColourEncoding.Straight,
      BLACK,
    )
    expect(turned.size).toEqual(turnedSize(FULL, 30))
    expect(nodesOf(turned)).toEqual(
      nodesOf({ ...expected, size: turnedSize(FULL, 30) }),
    )
    const red = draw('rotate', { angle: 30, background: '#ff000080' }).region(
      wholeArea(turned.drawn),
    )
    expect(red.nodes.at(-1)).toMatchObject({
      uniforms: expect.arrayContaining([1, 0, 0, 128 / 255]),
    })
  })

  it('turns any other angle one level finer than the view and shrinks it to the turned size there', () => {
    const context = contextAt(2)
    const turned = draw('rotate', { angle: 30 }, 2, context)
    expect(context.asked).toEqual([1])
    const finer = rotatedPicture(
      pictureAt(1),
      30,
      ColourEncoding.Straight,
      BLACK,
    )
    const size = turnedSize(FULL, 30)
    expect(nodesOf(turned)).toEqual(
      nodesOf({ ...resizedPicture(finer, levelSize(size, 2)), size }),
    )
  })

  it('extracts by moving the picture, at the view’s level when its offsets are whole pixels there', () => {
    const options = { left: 32, top: 10, width: 101, height: 60 }
    const size = { width: 101, height: 60 }
    expect(nodesOf(draw('extract', options, 1))).toEqual(
      nodesOf(
        moved(1, {
          size,
          drawn: levelSize(size, 1),
          at: { left: -16, top: -5 },
          extend: ExtendMode.Copy,
        }),
      ),
    )
  })

  it('extracts at the coarsest level where its offsets are whole pixels, then shrinks to the view, so it lands where the full-size picture shrunk has it', () => {
    const context = contextAt(3)
    const options = { left: 36, top: 10, width: 101, height: 60 }
    const size = { width: 101, height: 60 }
    const drawn = draw('extract', options, 3, context)
    expect(context.asked).toEqual([1])
    const finer = moved(1, {
      size,
      drawn: levelSize(size, 1),
      at: { left: -18, top: -5 },
      extend: ExtendMode.Copy,
    })
    expect(nodesOf(drawn)).toEqual(
      nodesOf({ ...resizedPicture(finer, levelSize(size, 3)), size }),
    )
  })

  it('refuses an extract that reaches past the picture, as Sharp does', () => {
    expect(() =>
      draw('extract', { left: 150, top: 0, width: 51, height: 10 }),
    ).toThrow(RenderPlanError)
  })

  interface ExtendCase {
    sides: { left?: number; top?: number; right?: number; bottom?: number }
    options: SharpStep['options']
    extend: ExtendMode
    background: FillColour
  }

  it.each<ExtendCase>([
    {
      sides: { left: 5, top: 3, right: 7, bottom: 1 },
      options: {},
      extend: ExtendMode.Background,
      background: BLACK,
    },
    {
      sides: { left: 5 },
      options: { extendWith: 'mirror' },
      extend: ExtendMode.Mirror,
      background: BLACK,
    },
    {
      sides: { top: 9 },
      options: { extendWith: 'repeat', background: 'teal' },
      extend: ExtendMode.Repeat,
      background: [0, 128 / 255, 128 / 255, 1],
    },
    {
      sides: { right: 4 },
      options: { extendWith: 'copy' },
      extend: ExtendMode.Copy,
      background: BLACK,
    },
  ])('extends by $options', ({ sides, options: extra, extend, background }) => {
    const options = { ...sides, ...extra }
    const { left = 0, top = 0, right = 0, bottom = 0 } = sides
    const size = {
      width: FULL.width + left + right,
      height: FULL.height + top + bottom,
    }
    expect(nodesOf(draw('extend', options, 0))).toEqual(
      nodesOf(
        moved(0, { size, drawn: size, at: { left, top }, extend, background }),
      ),
    )
  })

  it('extends by repeating as near full size as fits, since a repeat puts the picture’s far edge beside its near one, which shrinking blends (decision 33)', () => {
    const context = contextAt(4)
    draw('extend', { left: 16, right: 32, extendWith: 'repeat' }, 4, context)
    expect(context.asked).toEqual([1])
  })

  it('extends any other way at the coarsest level its offsets are whole at', () => {
    const context = contextAt(4)
    draw('extend', { left: 16, right: 32, extendWith: 'mirror' }, 4, context)
    expect(context.asked).toEqual([])
  })

  it('resizes with fill as libvips resamples, at the view’s level', () => {
    const size = { width: 120, height: 33 }
    const shrink = { across: 200 / 120, down: 150 / 33 }
    expect(nodesOf(draw('resize', { ...size, fit: 'fill' }, 1))).toEqual(
      nodesOf({
        ...resampledPicture(pictureAt(1), levelSize(size, 1), shrink),
        size,
      }),
    )
  })

  it('resizes and crops for cover', () => {
    const resized = { width: 100, height: 75 }
    const size = { width: 100, height: 40 }
    const resampled = {
      ...resampledPicture(pictureAt(0), resized, { across: 2, down: 2 }),
      size: resized,
    }
    expect(nodesOf(draw('resize', { ...size, position: 'north' }))).toEqual(
      nodesOf(
        movedPicture(resampled, {
          size,
          drawn: size,
          at: { left: 0, top: 0 },
          turns: 0,
          flip: false,
          flop: false,
          extend: ExtendMode.Copy,
          background: BLACK,
        }),
      ),
    )
  })

  it.each<{ op: string; options: SharpStep['options'] }>([
    { op: 'resize', options: { width: 40, kernel: 'cubic' } },
    { op: 'resize', options: { width: 40, height: 40, position: 'attention' } },
    { op: 'extend', options: { left: 4, background: 'rgb(1, 2, 3)' } },
    { op: 'rotate', options: { angle: 12, background: 'hsl(1, 2%, 3%)' } },
  ])('turns down $op with $options (decision 31)', ({ op, options }) => {
    expect(accepts(op, options)).toBe(false)
  })

  it('scales by a percentage, each side rounded, as the server scales', () => {
    const size = { width: 75, height: 98 }
    const shrink = { across: 200 / 75, down: 150 / 98 }
    expect(
      nodesOf(draw('scale', { percent: 37.5, verticalPercent: 65 }, 1)),
    ).toEqual(
      nodesOf({
        ...resampledPicture(pictureAt(1), levelSize(size, 1), shrink),
        size,
      }),
    )
  })
})

describe('the stand-in of an AI tool that changes the size (decision 7)', () => {
  it('scales the picture by its factor, as the server scales a stand-in', () => {
    const step: PlanScale = { kind: 'scale', factor: 4 }
    const size = { width: 800, height: 600 }
    const drawn = AI_STAND_IN_VERSION.draw(
      { stepId: 'ai', step, version: AI_STAND_IN_VERSION },
      pictureAt(2),
      contextAt(2),
    )
    const shrink = { across: 1 / 4, down: 1 / 4 }
    expect(nodesOf(drawn)).toEqual(
      nodesOf({
        ...resampledPicture(pictureAt(2), levelSize(size, 2), shrink),
        size,
      }),
    )
  })
})

describe('a resize that embeds against an edge', () => {
  it.each(['west', 'northwest', 'southwest'])(
    'shows its background beside a picture contained at %s, as Sharp does',
    (position) => {
      const options = { width: 400, height: 150, fit: 'contain', position }
      const resized = draw('resize', options)
      const size = { width: 400, height: 150 }
      expect(nodesOf(resized)).toEqual(
        nodesOf(moved(0, { size, drawn: size, background: BLACK })),
      )
    },
  )
})
