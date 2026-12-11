import { describe, expect, it } from 'vitest'

import { areaBounds, inpaintCrop, inpaintFill, inpaintTensors } from './inpaint'

const RGBA = 4

function picture(width: number, height: number, colour: number[]): Uint8Array {
  const pixels = new Uint8Array(width * height * RGBA)
  for (let index = 0; index < width * height; index += 1)
    pixels.set(colour, index * RGBA)
  return pixels
}

function areaOf(
  width: number,
  height: number,
  box: { left: number; top: number; width: number; height: number },
): Uint8Array {
  const greys = new Uint8Array(width * height)
  for (let y = box.top; y < box.top + box.height; y += 1)
    for (let x = box.left; x < box.left + box.width; x += 1)
      greys[y * width + x] = 255
  return greys
}

describe('the bounds of the area to fill', () => {
  it('is undefined when nothing is marked', () => {
    expect(areaBounds(new Uint8Array(12), 4, 3)).toBeUndefined()
  })

  it('is the box around every marked pixel', () => {
    const greys = new Uint8Array(20)
    greys[1 * 5 + 1] = 10
    greys[3 * 5 + 3] = 255
    expect(areaBounds(greys, 5, 4)).toEqual({
      left: 1,
      top: 1,
      width: 3,
      height: 3,
    })
  })
})

describe('the crop around the area (AI tools decision 20)', () => {
  it('is a square twice the area across, centred on it, when the picture allows', () => {
    expect(
      inpaintCrop(
        { left: 450, top: 450, width: 100, height: 60 },
        { width: 1000, height: 1000 },
        { size: 512, minimum: 64 },
      ),
    ).toEqual({ left: 400, top: 380, width: 200, height: 200 })
  })

  it('is at least the smallest context around a small area', () => {
    expect(
      inpaintCrop(
        { left: 500, top: 500, width: 4, height: 4 },
        { width: 1000, height: 1000 },
        { size: 512, minimum: 64 },
      ),
    ).toEqual({ left: 470, top: 470, width: 64, height: 64 })
  })

  it('stays on the picture, moved in from its edge', () => {
    expect(
      inpaintCrop(
        { left: 0, top: 0, width: 50, height: 50 },
        { width: 1000, height: 1000 },
        { size: 512, minimum: 64 },
      ),
    ).toEqual({ left: 0, top: 0, width: 100, height: 100 })
  })

  it('is the whole picture when the picture is smaller than the crop', () => {
    expect(
      inpaintCrop(
        { left: 10, top: 5, width: 60, height: 20 },
        { width: 80, height: 30 },
        { size: 512, minimum: 64 },
      ),
    ).toEqual({ left: 0, top: 0, width: 80, height: 30 })
  })

  it('always holds the whole area', () => {
    const area = { left: 3, top: 700, width: 900, height: 290 }
    const crop = inpaintCrop(
      area,
      { width: 1000, height: 1000 },
      { size: 512, minimum: 64 },
    )
    expect(crop.left).toBeLessThanOrEqual(area.left)
    expect(crop.top).toBeLessThanOrEqual(area.top)
    expect(crop.left + crop.width).toBeGreaterThanOrEqual(
      area.left + area.width,
    )
    expect(crop.top + crop.height).toBeGreaterThanOrEqual(
      area.top + area.height,
    )
  })
})

describe("the model's input", () => {
  it('is the crop scaled to the model square in 0 to 1, with the area blanked and marked 1', () => {
    const width = 8
    const height = 8
    const pixels = picture(width, height, [255, 0, 51, 255])
    const greys = areaOf(width, height, {
      left: 4,
      top: 4,
      width: 4,
      height: 4,
    })
    const { image, mask } = inpaintTensors(
      pixels,
      width,
      height,
      greys,
      { left: 0, top: 0, width: 8, height: 8 },
      4,
    )
    expect(image).toHaveLength(3 * 16)
    expect(mask).toHaveLength(16)
    expect(mask[0]).toBe(0)
    expect(mask[15]).toBe(1)
    expect(image[0]).toBeCloseTo(1)
    expect(image[16]).toBeCloseTo(0)
    expect(image[32]).toBeCloseTo(0.2)
    expect(image[15]).toBe(0)
  })

  it('marks a thin stroke even when the crop is scaled down', () => {
    const width = 16
    const height = 16
    const greys = areaOf(width, height, {
      left: 5,
      top: 0,
      width: 1,
      height: 16,
    })
    const { mask } = inpaintTensors(
      picture(width, height, [0, 0, 0, 255]),
      width,
      height,
      greys,
      { left: 0, top: 0, width: 16, height: 16 },
      4,
    )
    expect([...mask.subarray(0, 4)]).toEqual([0, 1, 0, 0])
  })
})

describe('the fill', () => {
  it("is the model's colours over the crop, showing only inside the area", () => {
    const size = 2
    const output = new Float32Array(3 * size * size)
    output.fill(200, 0, 4)
    output.fill(100, 4, 8)
    output.fill(50, 8, 12)
    const greys = areaOf(4, 4, { left: 2, top: 2, width: 2, height: 2 })
    const fill = inpaintFill(
      output,
      { left: 2, top: 2, width: 2, height: 2 },
      greys,
      4,
      { size, max: 255 },
    )
    expect(fill.width).toBe(2)
    expect(fill.height).toBe(2)
    expect([...fill.data.subarray(0, 4)]).toEqual([200, 100, 50, 255])
  })

  it('is transparent outside the area and scales a model that gives 0 to 1', () => {
    const output = new Float32Array(3).fill(0.5)
    const greys = new Uint8Array([0, 255])
    const fill = inpaintFill(
      output,
      { left: 0, top: 0, width: 2, height: 1 },
      greys,
      2,
      { size: 1, max: 1 },
    )
    expect([...fill.data]).toEqual([128, 128, 128, 0, 128, 128, 128, 255])
  })

  it('refuses an answer of the wrong size', () => {
    expect(() =>
      inpaintFill(
        new Float32Array(5),
        { left: 0, top: 0, width: 1, height: 1 },
        new Uint8Array(1),
        1,
        { size: 2, max: 255 },
      ),
    ).toThrow(RangeError)
  })
})
