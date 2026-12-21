import { describe, expect, it } from 'vitest'

import {
  rotatedPicture,
  turnedSize,
  unreached,
} from '@/features/render-engine/pictures/rotated-picture'
import { SEE_THROUGH } from '@/features/render-engine/pictures/fill-picture'
import {
  ColourEncoding,
  RenderProgram,
} from '@/features/render-engine/programs'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const STRAIGHT = ColourEncoding.Straight
const PREMULTIPLIED = ColourEncoding.Premultiplied

describe('turnedSize, as libvips sizes a turned picture', () => {
  it('keeps the size for a whole turn and swaps the sides for a quarter turn', () => {
    expect(turnedSize({ width: 40, height: 20 }, 0)).toEqual({
      width: 40,
      height: 20,
    })
    expect(turnedSize({ width: 40, height: 20 }, -360)).toEqual({
      width: 40,
      height: 20,
    })
    expect(turnedSize({ width: 40, height: 20 }, 90)).toEqual({
      width: 20,
      height: 40,
    })
    expect(turnedSize({ width: 40, height: 20 }, 180)).toEqual({
      width: 40,
      height: 20,
    })
  })

  it('grows to hold the turned corners, rounded', () => {
    expect(turnedSize({ width: 10, height: 10 }, 30)).toEqual({
      width: 14,
      height: 14,
    })
    expect(turnedSize({ width: 40, height: 20 }, -45)).toEqual({
      width: 42,
      height: 42,
    })
  })
})

describe('a picture turned as libvips turns one', () => {
  it('is the picture itself for a whole turn', () => {
    const input = recordingPicture('p', { width: 4, height: 2 })
    expect(rotatedPicture(input, 360, STRAIGHT, SEE_THROUGH)).toBe(input)
  })

  it('turns a quarter by whole pixels, from where the turned last pixels start', () => {
    const input = recordingPicture('p', { width: 4, height: 2 })
    const picture = rotatedPicture(input, 90, STRAIGHT, SEE_THROUGH)
    expect(picture.drawn).toEqual({ width: 2, height: 4 })
    const region = picture.region({ left: 0, top: 0, width: 2, height: 4 })
    expect(region.nodes).toMatchObject([
      {
        program: RenderProgram.Rotate,
        inputs: [recordedKey('p', { left: 0, top: 0, width: 4, height: 2 })],
        uniforms: [0, 1, -1, 0, STRAIGHT, 0, 0, 4, 2, 0, 0, 0, 0],
        width: 2,
        height: 4,
      },
    ])
  })

  it('reads only the part of the picture a region turns from, a pixel more each side', () => {
    const input = recordingPicture('p', { width: 4, height: 2 })
    const region = rotatedPicture(input, 90, PREMULTIPLIED, SEE_THROUGH).region(
      {
        left: 0,
        top: 2,
        width: 2,
        height: 2,
      },
    )
    expect(input.asked).toEqual([{ left: 1, top: 0, width: 3, height: 2 }])
    expect(region.nodes).toMatchObject([
      { uniforms: [0, 1, -1, 2, PREMULTIPLIED, 1, 0, 4, 2, 0, 0, 0, 0] },
    ])
  })

  it('takes the cosine and sine of the angle and where the turned picture starts', () => {
    const input = recordingPicture('p', { width: 10, height: 10 })
    const region = rotatedPicture(input, 30, STRAIGHT, SEE_THROUGH).region({
      left: 0,
      top: 0,
      width: 14,
      height: 14,
    })
    const [pass] = region.nodes
    if (pass?.kind !== 'pass') throw new Error('No pass.')
    const angle = Math.PI / 6
    expect(pass.uniforms[0]).toBeCloseTo(Math.cos(angle), 12)
    expect(pass.uniforms[1]).toBeCloseTo(Math.sin(angle), 12)
    expect(pass.uniforms.slice(2)).toEqual([
      -5,
      0,
      STRAIGHT,
      0,
      0,
      10,
      10,
      0,
      0,
      0,
      0,
    ])
  })

  it('draws a region whose source lies wholly past the picture’s edges as see-through, reading nothing', () => {
    const input = recordingPicture('p', { width: 10, height: 10 })
    const region = rotatedPicture(input, 30, STRAIGHT, SEE_THROUGH).region({
      left: 0,
      top: 0,
      width: 1,
      height: 1,
    })
    expect(input.asked).toEqual([])
    expect(region.nodes).toMatchObject([
      { program: RenderProgram.Fill, uniforms: [0, 0, 0, 0] },
    ])
  })

  it('takes the background it shows past the picture’s edges, and fills a region wholly past them with it as libvips writes it', () => {
    const input = recordingPicture('p', { width: 10, height: 10 })
    const background = [1, 0, 0, 0.5] as const
    const turned = rotatedPicture(input, 30, STRAIGHT, background)
    const inside = turned.region({ left: 0, top: 0, width: 14, height: 14 })
    const [pass] = inside.nodes
    if (pass?.kind !== 'pass') throw new Error('No pass.')
    expect(pass.uniforms.slice(-4)).toEqual([1, 0, 0, 0.5])
    const past = turned.region({ left: 0, top: 0, width: 1, height: 1 })
    expect(past.nodes).toMatchObject([
      { program: RenderProgram.Fill, uniforms: unreached(background) },
    ])
  })

  it('writes the background where the picture reaches nowhere near as libvips does: divided by its alpha, cast down to whole levels', () => {
    expect(unreached([51 / 255, 102 / 255, 153 / 255, 128 / 255])).toEqual([
      101 / 255,
      203 / 255,
      1,
      128 / 255,
    ])
    expect(unreached([1, 0, 0, 1])).toEqual([1, 0, 0, 1])
    expect(unreached([0.2, 0.4, 0.6, 0])).toEqual([0, 0, 0, 0])
  })

  it('names the turned region by its input, angle, encoding and place', () => {
    const input = recordingPicture('p', { width: 10, height: 10 })
    const area = { left: 2, top: 2, width: 5, height: 5 }
    const key = (degrees: number, encoding: ColourEncoding, at = area) =>
      rotatedPicture(input, degrees, encoding, SEE_THROUGH).region(at).drawn.key
    expect(key(30, STRAIGHT)).toBe(key(30, STRAIGHT))
    expect(key(30, STRAIGHT)).not.toBe(key(31, STRAIGHT))
    expect(key(30, STRAIGHT)).not.toBe(key(30, PREMULTIPLIED))
    expect(key(30, STRAIGHT)).not.toBe(key(30, STRAIGHT, { ...area, top: 3 }))
  })
})
