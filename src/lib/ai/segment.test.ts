// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { segmentGreys, segmentInput, segmentPrompt } from './segment.ts'
import type { SegmentSpec } from './segment.ts'

const SPEC: SegmentSpec = {
  size: 4,
  mean: [0.5, 0.5, 0.5],
  std: [0.5, 0.5, 0.5],
}
const OPAQUE_WHITE = [255, 255, 255, 255]

function picture(width: number, height: number, pixel = OPAQUE_WHITE) {
  return new Uint8Array(
    Array(width * height)
      .fill(pixel)
      .flat(),
  )
}

describe('segmentInput', () => {
  it('scales the longest side to the model size, keeps the proportions and pads the rest with zeros', () => {
    const tensor = segmentInput(picture(4, 2), 4, 2, SPEC)
    expect(tensor).toHaveLength(3 * 16)
    for (let channel = 0; channel < 3; channel += 1) {
      const plane = [...tensor.slice(channel * 16, channel * 16 + 16)]
      expect(plane.slice(0, 8)).toEqual(Array(8).fill(1))
      expect(plane.slice(8)).toEqual(Array(8).fill(0))
    }
  })

  it('pads on the right of a tall picture', () => {
    const tensor = segmentInput(picture(2, 4), 2, 4, SPEC)
    const red = [...tensor.slice(0, 16)]
    for (let row = 0; row < 4; row += 1)
      expect(red.slice(row * 4, row * 4 + 4)).toEqual([1, 1, 0, 0])
  })

  it('lays transparent pixels on mid grey', () => {
    const tensor = segmentInput(picture(4, 4, [255, 0, 0, 0]), 4, 4, SPEC)
    for (const value of tensor) expect(value).toBeCloseTo(0, 1)
  })
})

describe('segmentPrompt', () => {
  it('scales points into the model size and labels them 1 to add and 0 to leave out', () => {
    const prompt = segmentPrompt(
      {
        points: [
          { x: 2, y: 1, include: true },
          { x: 6, y: 3, include: false },
        ],
      },
      8,
      4,
      4,
    )
    expect([...prompt.points]).toEqual([1, 0.5, 3, 1.5])
    expect([...prompt.labels]).toEqual([1n, 0n])
    expect(prompt.count).toBe(2)
    expect(prompt.box).toBeUndefined()
  })

  it('gives a box as its corners in the model size', () => {
    const prompt = segmentPrompt(
      { points: [], box: { left: 2, top: 1, width: 4, height: 2 } },
      8,
      4,
      4,
    )
    expect(prompt.count).toBe(0)
    expect([...(prompt.box ?? [])]).toEqual([1, 0.5, 3, 1.5])
  })
})

describe('segmentGreys', () => {
  const masks = new Float32Array([
    ...[-20, -20, -20, -20],
    ...[20, 20, -20, -20],
  ])

  it('keeps the mask the model scores best and scales it to the picture', () => {
    const greys = segmentGreys(
      {
        masks,
        scores: new Float32Array([0.2, 0.9]),
        count: 2,
        width: 2,
        height: 2,
      },
      picture(2, 2),
      2,
      2,
      SPEC,
    )
    expect([...greys]).toEqual([255, 255, 0, 0])
  })

  it('reads only the part of the mask the picture covers, not the padding', () => {
    const tall = new Float32Array([20, -20, 20, -20])
    const greys = segmentGreys(
      {
        masks: tall,
        scores: new Float32Array([1]),
        count: 1,
        width: 2,
        height: 2,
      },
      picture(1, 2),
      1,
      2,
      SPEC,
    )
    expect([...greys]).toEqual([255, 255])
  })

  it('never selects what the layer leaves transparent', () => {
    const pixels = new Uint8Array([
      ...OPAQUE_WHITE,
      0,
      0,
      0,
      0,
      0,
      0,
      0,
      128,
      ...OPAQUE_WHITE,
    ])
    const greys = segmentGreys(
      {
        masks: new Float32Array(Array(4).fill(20)),
        scores: new Float32Array([1]),
        count: 1,
        width: 2,
        height: 2,
      },
      pixels,
      2,
      2,
      SPEC,
    )
    expect([...greys]).toEqual([255, 0, 128, 255])
  })

  it('refuses a mask whose size does not match what the model said', () => {
    expect(() =>
      segmentGreys(
        {
          masks: new Float32Array(3),
          scores: new Float32Array([1]),
          count: 1,
          width: 2,
          height: 2,
        },
        picture(2, 2),
        2,
        2,
        SPEC,
      ),
    ).toThrow(RangeError)
  })
})
