import { describe, expect, it } from 'vitest'

import { DENOISE_OVERLAP, DenoiseTiles, tileOrigins } from './denoise'

const RGBA = 4

function picture(width: number, height: number): Uint8Array {
  const pixels = new Uint8Array(width * height * RGBA)
  for (let index = 0; index < width * height; index += 1) {
    pixels[index * RGBA] = (index * 7) % 256
    pixels[index * RGBA + 1] = (index * 13) % 256
    pixels[index * RGBA + 2] = (index * 29) % 256
    pixels[index * RGBA + 3] = 255 - (index % 200)
  }
  return pixels
}

/** Runs every tile through `model` and gives the finished picture. */
function denoised(
  pixels: Uint8Array,
  width: number,
  height: number,
  tile: number,
  model: (input: Float32Array) => Float32Array,
): Uint8Array {
  const tiles = new DenoiseTiles(width, height, tile)
  for (const at of tiles.tiles()) tiles.add(at, model(tiles.input(pixels, at)))
  return tiles.result(pixels)
}

describe('tileOrigins', () => {
  it('covers the length with tiles that overlap by twice the overlap at least', () => {
    expect(tileOrigins(1280, 512, DENOISE_OVERLAP)).toEqual([0, 448, 768])
  })

  it('gives one tile when the length fits in one', () => {
    expect(tileOrigins(512, 512, DENOISE_OVERLAP)).toEqual([0])
    expect(tileOrigins(100, 512, DENOISE_OVERLAP)).toEqual([0])
  })
})

describe('DenoiseTiles (AI tools decision 37)', () => {
  it('gives back the picture unchanged when the model changes nothing, across tile edges', () => {
    const pixels = picture(1100, 700)
    expect(denoised(pixels, 1100, 700, 512, (input) => input)).toEqual(pixels)
  })

  it('fills a tile larger than the picture by repeating its edge, and keeps only the picture', () => {
    const pixels = picture(30, 20)
    const tiles = new DenoiseTiles(30, 20, 64)
    const [only] = tiles.tiles()
    if (only === undefined) throw new Error('No tile.')
    const input = tiles.input(pixels, only)
    expect(input).toHaveLength(3 * 64 * 64)
    const lastInRow = (29 * RGBA) as number
    expect(input[63]).toBeCloseTo((pixels[lastInRow] ?? 0) / 255)
    expect(denoised(pixels, 30, 20, 64, (value) => value)).toEqual(pixels)
  })

  it("takes the colours from the model and keeps the picture's own transparency", () => {
    const pixels = picture(600, 600)
    const result = denoised(pixels, 600, 600, 512, (input) =>
      input.map(() => 0.5),
    )
    expect(result[0]).toBe(128)
    expect(result[1]).toBe(128)
    expect(result[2]).toBe(128)
    expect(result[3]).toBe(pixels[3])
    expect(result[result.length - 1]).toBe(pixels[pixels.length - 1])
  })

  it('blends overlapping tiles so the change from one tile to the next is gradual', () => {
    const tiles = new DenoiseTiles(1000, 512, 512)
    const pixels = picture(1000, 512)
    for (const at of tiles.tiles())
      tiles.add(at, new Float32Array(3 * 512 * 512).fill(at.x === 0 ? 0 : 1))
    const result = tiles.result(pixels)
    const row = 256
    const red = (x: number): number => result[(row * 1000 + x) * RGBA] ?? -1
    expect(red(100)).toBe(0)
    expect(red(900)).toBe(255)
    let previous = 0
    for (let x = 488; x < 512; x += 1) {
      expect(red(x)).toBeGreaterThanOrEqual(previous)
      previous = red(x)
    }
    expect(red(500)).toBeGreaterThan(0)
    expect(red(500)).toBeLessThan(255)
  })

  it('refuses a model output of the wrong size', () => {
    const tiles = new DenoiseTiles(10, 10, 16)
    const [only] = tiles.tiles()
    if (only === undefined) throw new Error('No tile.')
    expect(() => tiles.add(only, new Float32Array(5))).toThrow(/size/)
  })
})
