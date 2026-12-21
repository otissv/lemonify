import { describe, expect, it } from 'vitest'

import {
  SUBJECT_THRESHOLD,
  coverWindow,
  subjectBox,
  subjectRegion,
} from './subject-crop.ts'

function matte(
  width: number,
  height: number,
  white: { left: number; top: number; width: number; height: number },
  grey = 255,
): Uint8Array {
  const greys = new Uint8Array(width * height)
  for (let y = white.top; y < white.top + white.height; y += 1)
    greys.fill(
      grey,
      y * width + white.left,
      y * width + white.left + white.width,
    )
  return greys
}

describe('the subject U²-Net finds (AI tools decision 57)', () => {
  it('is the box around every pixel brighter than the threshold', () => {
    const greys = matte(20, 10, { left: 3, top: 2, width: 5, height: 4 })
    expect(subjectBox(greys, 20, 10)).toEqual({
      left: 3,
      top: 2,
      width: 5,
      height: 4,
    })
  })

  it('leaves out pixels at the threshold and keeps those just above it', () => {
    const dim = matte(
      8,
      8,
      { left: 0, top: 0, width: 8, height: 8 },
      SUBJECT_THRESHOLD,
    )
    expect(subjectBox(dim, 8, 8)).toBeUndefined()
    const bright = matte(
      8,
      8,
      { left: 2, top: 2, width: 1, height: 1 },
      SUBJECT_THRESHOLD + 1,
    )
    expect(subjectBox(bright, 8, 8)).toEqual({
      left: 2,
      top: 2,
      width: 1,
      height: 1,
    })
  })

  it('is nothing when the matte is dark everywhere', () => {
    expect(subjectBox(new Uint8Array(16), 4, 4)).toBeUndefined()
  })

  it('refuses a matte that is not the size it is said to be', () => {
    expect(() => subjectBox(new Uint8Array(10), 4, 4)).toThrow(RangeError)
  })
})

describe('the part of the picture a cover resize keeps', () => {
  it('spans the whole height when the shape asked for is taller than the picture', () => {
    expect(
      coverWindow({ width: 1000, height: 800 }, { width: 400, height: 800 }),
    ).toEqual({ width: 400, height: 800 })
  })

  it('spans the whole width when the shape asked for is wider than the picture', () => {
    expect(
      coverWindow({ width: 600, height: 900 }, { width: 160, height: 90 }),
    ).toEqual({ width: 600, height: 338 })
  })

  it('is the same for any size of the same shape', () => {
    expect(
      coverWindow({ width: 1000, height: 800 }, { width: 40, height: 80 }),
    ).toEqual(
      coverWindow({ width: 1000, height: 800 }, { width: 400, height: 800 }),
    )
  })
})

describe('where Attention looks for the crop (AI tools decision 57)', () => {
  const picture = { width: 1000, height: 800 }
  const tall = { width: 400, height: 800 }

  it('is a window the size of the crop centred on a subject that fits in it', () => {
    expect(
      subjectRegion(
        picture,
        { left: 650, top: 300, width: 100, height: 200 },
        tall,
      ),
    ).toEqual({ left: 500, top: 0, width: 400, height: 800 })
  })

  it('stays inside the picture when the subject is near an edge', () => {
    expect(
      subjectRegion(
        picture,
        { left: 900, top: 0, width: 100, height: 100 },
        tall,
      ),
    ).toEqual({ left: 600, top: 0, width: 400, height: 800 })
    expect(
      subjectRegion(picture, { left: 0, top: 0, width: 50, height: 100 }, tall),
    ).toEqual({ left: 0, top: 0, width: 400, height: 800 })
  })

  it('is the whole subject across when it is wider than the crop, for Attention to choose within', () => {
    expect(
      subjectRegion(
        picture,
        { left: 100, top: 200, width: 700, height: 300 },
        tall,
      ),
    ).toEqual({ left: 100, top: 0, width: 700, height: 800 })
  })

  it('keeps the crop at the size a plain cover resize gives, so only where it lands changes', () => {
    const region = subjectRegion(
      picture,
      { left: 100, top: 200, width: 700, height: 300 },
      tall,
    )
    const window = coverWindow(picture, tall)
    expect(region.height).toBe(window.height)
    expect(region.width).toBeGreaterThanOrEqual(window.width)
  })

  it('is the whole picture when there is no subject, so Attention chooses as it does on its own', () => {
    expect(subjectRegion(picture, undefined, tall)).toEqual({
      left: 0,
      top: 0,
      width: 1000,
      height: 800,
    })
  })

  it('works down the picture for a wide crop of a tall picture', () => {
    expect(
      subjectRegion(
        { width: 600, height: 900 },
        { left: 200, top: 100, width: 200, height: 100 },
        { width: 160, height: 90 },
      ),
    ).toEqual({ left: 0, top: 0, width: 600, height: 338 })
    expect(
      subjectRegion(
        { width: 600, height: 900 },
        { left: 200, top: 600, width: 200, height: 100 },
        { width: 160, height: 90 },
      ),
    ).toEqual({ left: 0, top: 481, width: 600, height: 338 })
  })
})
