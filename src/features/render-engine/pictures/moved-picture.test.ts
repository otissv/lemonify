import { describe, expect, it } from 'vitest'

import { SEE_THROUGH } from '@/features/render-engine/pictures/fill-picture'
import { movedPicture } from '@/features/render-engine/pictures/moved-picture'
import type { Move } from '@/features/render-engine/pictures/moved-picture'
import { ExtendMode, RenderProgram } from '@/features/render-engine/programs'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const RED = [1, 0, 0, 1] as const

function move(changes: Partial<Move>): Move {
  return {
    size: { width: 8, height: 6 },
    drawn: { width: 8, height: 6 },
    at: { left: 0, top: 0 },
    turns: 0,
    flip: false,
    flop: false,
    extend: ExtendMode.Background,
    background: SEE_THROUGH,
    ...changes,
  }
}

describe('a picture moved whole pixels at a time, as libvips’ rot, flip, extract_area and embed move it', () => {
  it('has the size it is moved to, at full size and at its level', () => {
    const input = recordingPicture('p', { width: 8, height: 6 })
    const moved = movedPicture(
      input,
      move({
        size: { width: 20, height: 12 },
        drawn: { width: 10, height: 6 },
      }),
    )
    expect(moved.size).toEqual({ width: 20, height: 12 })
    expect(moved.drawn).toEqual({ width: 10, height: 6 })
  })

  it('flips by reading the rows a region mirrors', () => {
    const input = recordingPicture('p', { width: 8, height: 6 })
    const area = { left: 1, top: 0, width: 3, height: 2 }
    const region = movedPicture(input, move({ flip: true })).region(area)
    const read = { left: 1, top: 4, width: 3, height: 2 }
    expect(input.asked).toEqual([read])
    expect(region.nodes).toEqual([
      {
        kind: 'pass',
        key: region.drawn.key,
        program: RenderProgram.Move,
        inputs: [recordedKey('p', read)],
        uniforms: [
          1,
          0,
          0,
          0,
          8,
          6,
          1,
          4,
          0,
          1,
          0,
          ExtendMode.Background,
          0,
          0,
          0,
          0,
        ],
        width: 3,
        height: 2,
      },
    ])
  })

  it('flops by reading the columns a region mirrors', () => {
    const input = recordingPicture('p', { width: 8, height: 6 })
    movedPicture(input, move({ flop: true })).region({
      left: 0,
      top: 1,
      width: 2,
      height: 3,
    })
    expect(input.asked).toEqual([{ left: 6, top: 1, width: 2, height: 3 }])
  })

  it.each([
    { turns: 1 as const, read: { left: 0, top: 3, width: 2, height: 3 } },
    { turns: 2 as const, read: { left: 6, top: 4, width: 3, height: 2 } },
    { turns: 3 as const, read: { left: 7, top: 0, width: 2, height: 3 } },
  ])(
    'turns $turns quarters clockwise, its sides swapped for an odd number, reading what a region turns from',
    ({ turns, read }) => {
      const input = recordingPicture('p', { width: 9, height: 6 })
      const size =
        turns === 2 ? { width: 9, height: 6 } : { width: 6, height: 9 }
      const moved = movedPicture(input, move({ size, drawn: size, turns }))
      moved.region({ left: 0, top: 0, width: 3, height: 2 })
      expect(input.asked).toEqual([read])
    },
  )

  it('extracts by placing the picture up and to the left, reading only the part a region shows', () => {
    const input = recordingPicture('p', { width: 100, height: 80 })
    const moved = movedPicture(
      input,
      move({
        size: { width: 30, height: 20 },
        drawn: { width: 30, height: 20 },
        at: { left: -40, top: -10 },
      }),
    )
    moved.region({ left: 5, top: 5, width: 10, height: 10 })
    expect(input.asked).toEqual([{ left: 45, top: 15, width: 10, height: 10 }])
  })

  it('fills a region wholly past the picture with the background, reading nothing', () => {
    const input = recordingPicture('p', { width: 8, height: 6 })
    const moved = movedPicture(
      input,
      move({
        size: { width: 20, height: 6 },
        drawn: { width: 20, height: 6 },
        at: { left: 10, top: 0 },
        background: RED,
      }),
    )
    const region = moved.region({ left: 0, top: 0, width: 10, height: 6 })
    expect(input.asked).toEqual([])
    expect(region.nodes).toMatchObject([
      { program: RenderProgram.Fill, uniforms: [...RED] },
    ])
  })

  it('reads the edge pixels a region past the picture copies', () => {
    const input = recordingPicture('p', { width: 8, height: 6 })
    const moved = movedPicture(
      input,
      move({
        size: { width: 20, height: 6 },
        drawn: { width: 20, height: 6 },
        at: { left: 10, top: 0 },
        extend: ExtendMode.Copy,
      }),
    )
    moved.region({ left: 0, top: 0, width: 10, height: 6 })
    expect(input.asked).toEqual([{ left: 0, top: 0, width: 1, height: 6 }])
  })

  it.each([ExtendMode.Repeat, ExtendMode.Mirror])(
    'reads the whole side a region past the picture tiles or mirrors (%s)',
    (extend) => {
      const input = recordingPicture('p', { width: 8, height: 6 })
      const moved = movedPicture(
        input,
        move({
          size: { width: 20, height: 6 },
          drawn: { width: 20, height: 6 },
          at: { left: 10, top: 0 },
          extend,
        }),
      )
      moved.region({ left: 0, top: 2, width: 12, height: 2 })
      expect(input.asked).toEqual([{ left: 0, top: 2, width: 8, height: 2 }])
    },
  )

  it('names a region by its input, the move and its place', () => {
    const input = recordingPicture('p', { width: 8, height: 6 })
    const area = { left: 0, top: 0, width: 4, height: 4 }
    const key = (changes: Partial<Move>, at = area) =>
      movedPicture(input, move(changes)).region(at).drawn.key
    expect(key({ flip: true })).toBe(key({ flip: true }))
    expect(key({ flip: true })).not.toBe(key({ flop: true }))
    expect(key({ flip: true })).not.toBe(
      key({ flip: true }, { ...area, left: 1 }),
    )
  })
})
