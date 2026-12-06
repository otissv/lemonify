import { MAX_BUCKET_RUNS } from './area-runs'
import { describe, expect, it } from 'vitest'

import { BucketAreaError, findBucketArea } from './bucket-area'
import type { AreaPicture } from './bucket-area'

const R = [255, 0, 0, 255] as const
const G = [0, 255, 0, 255] as const
const r = [240, 10, 10, 255] as const

/** A picture from rows of pixels, its top left corner at `left`, `top` in layer coordinates. */
function picture(
  rows: ReadonlyArray<ReadonlyArray<readonly number[]>>,
  left = 0,
  top = 0,
): AreaPicture {
  const height = rows.length
  const width = rows[0]?.length ?? 0
  const data = new Uint8Array(width * height * 4)
  for (const [y, row] of rows.entries()) {
    for (const [x, pixel] of row.entries()) data.set(pixel, (y * width + x) * 4)
  }
  return { data, width, height, left, top }
}

const BOX = { left: 0, top: 0, right: 4, bottom: 3 }

const SPLIT = picture([
  [R, R, G, R],
  [R, G, G, R],
  [G, G, R, R],
])

describe('the area a bucket fills (painting decisions 35 and 40)', () => {
  it('spreads from the point to touching pixels of the same colour', () => {
    expect(
      findBucketArea(SPLIT, BOX, {
        at: [0.5, 0.5],
        tolerance: 0,
        contiguous: true,
      }),
    ).toEqual({
      top: 0,
      rows: [
        [0, 2],
        [0, 1],
      ],
    })
  })

  it('takes every pixel of the same colour when not contiguous', () => {
    expect(
      findBucketArea(SPLIT, BOX, {
        at: [0.5, 0.5],
        tolerance: 0,
        contiguous: false,
      }),
    ).toEqual({
      top: 0,
      rows: [
        [0, 2, 3, 4],
        [0, 1, 3, 4],
        [2, 4],
      ],
    })
  })

  it('takes colours within the tolerance of the one clicked, on every channel', () => {
    const near = picture([[R, r, G]])
    const box = { left: 0, top: 0, right: 3, bottom: 1 }

    expect(
      findBucketArea(near, box, {
        at: [0, 0],
        tolerance: 14,
        contiguous: true,
      }),
    ).toEqual({ top: 0, rows: [[0, 1]] })
    expect(
      findBucketArea(near, box, {
        at: [0, 0],
        tolerance: 15,
        contiguous: true,
      }),
    ).toEqual({ top: 0, rows: [[0, 2]] })
  })

  it('treats the part of the canvas past the picture as transparent', () => {
    const small = picture([[R]], 1, 1)
    const box = { left: 0, top: 0, right: 3, bottom: 3 }

    expect(
      findBucketArea(small, box, {
        at: [0, 0],
        tolerance: 0,
        contiguous: true,
      }),
    ).toEqual({
      top: 0,
      rows: [
        [0, 3],
        [0, 1, 2, 3],
        [0, 3],
      ],
    })
  })

  it('fills the whole part over the canvas of a layer with nothing on it', () => {
    const box = { left: -2, top: 3, right: 1, bottom: 5 }

    expect(
      findBucketArea(undefined, box, {
        at: [0, 4],
        tolerance: 0,
        contiguous: true,
      }),
    ).toEqual({
      top: 3,
      rows: [
        [-2, 1],
        [-2, 1],
      ],
    })
  })

  it('keeps the area inside the part of the layer over the canvas', () => {
    const wide = picture([[R, R, R, R, R, R]], -1, 0)
    const box = { left: 0, top: 0, right: 3, bottom: 1 }

    expect(
      findBucketArea(wide, box, { at: [1, 0], tolerance: 0, contiguous: true }),
    ).toEqual({ top: 0, rows: [[0, 3]] })
  })

  it('refuses a point off the part of the layer over the canvas', () => {
    const find = (): unknown =>
      findBucketArea(SPLIT, BOX, { at: [4, 0], tolerance: 0, contiguous: true })

    expect(find).toThrow(BucketAreaError)
    expect(find).toThrow('The paint bucket was used off the canvas.')
  })

  it('refuses an area too detailed to keep, rather than saving part of it', () => {
    const width = MAX_BUCKET_RUNS * 2 + 2
    const row: Array<readonly number[]> = []
    for (let x = 0; x < width; x += 1) row.push(x % 2 === 0 ? R : G)
    const stripes = picture([row])
    const box = { left: 0, top: 0, right: width, bottom: 1 }

    expect(() =>
      findBucketArea(stripes, box, {
        at: [0, 0],
        tolerance: 0,
        contiguous: false,
      }),
    ).toThrow(
      `The area is too detailed to fill: it has more than ${MAX_BUCKET_RUNS.toLocaleString('en')} runs. Raise the tolerance or fill a smaller part.`,
    )
  })
})
