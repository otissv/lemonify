import { describe, expect, it } from 'vitest'

import {
  GaussianNoise,
  MAX_SEED,
  blendKept,
  guidedNoise,
  guidedPrior,
  latentKeep,
  modelPixels,
  picturePixels,
} from './generative-fill'

describe('seeded noise for generative fill (AI tools decision 104)', () => {
  it('gives the same numbers for the same seed, and others for another', () => {
    const first = new GaussianNoise(42).next(64)
    expect([...new GaussianNoise(42).next(64)]).toEqual([...first])
    expect([...new GaussianNoise(43).next(64)]).not.toEqual([...first])
  })

  it('carries on where it stopped, so two draws are one long draw', () => {
    const noise = new GaussianNoise(7)
    const joined = [...noise.next(5), ...noise.next(6)]
    expect(joined).toEqual([...new GaussianNoise(7).next(11)])
  })

  it('is normal: mean about 0 and spread about 1', () => {
    const values = new GaussianNoise(1).next(200_000)
    let sum = 0
    let squares = 0
    for (const value of values) {
      sum += value
      squares += value * value
    }
    const mean = sum / values.length
    expect(Math.abs(mean)).toBeLessThan(0.01)
    expect(Math.abs(squares / values.length - mean * mean - 1)).toBeLessThan(
      0.02,
    )
    for (const value of values) expect(Number.isFinite(value)).toBe(true)
  })

  it('takes any whole seed from 0 to 2³² − 1 and refuses others', () => {
    expect(MAX_SEED).toBe(2 ** 32 - 1)
    expect(() => new GaussianNoise(0)).not.toThrow()
    expect(() => new GaussianNoise(MAX_SEED)).not.toThrow()
    expect(() => new GaussianNoise(-1)).toThrow(RangeError)
    expect(() => new GaussianNoise(1.5)).toThrow(RangeError)
    expect(() => new GaussianNoise(2 ** 32)).toThrow(RangeError)
  })
})

describe("the painted area in MoVQ's latent space, as diffusers prepares it", () => {
  it('scales the area down by nearest pixel and keeps one latent pixel less around it', () => {
    const size = 16
    const mask = new Float32Array(size * size)
    for (let y = 8; y < 12; y += 1)
      for (let x = 8; x < 12; x += 1) mask[y * size + x] = 1
    const keep = latentKeep(mask, size, 4)
    expect([...keep]).toEqual([1, 1, 1, 1, 1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0])
  })

  it('keeps everything when nothing is painted', () => {
    expect([...latentKeep(new Float32Array(64), 8, 2)]).toEqual([1, 1, 1, 1])
  })

  it('refuses a mask that is not the square it is said to be, or a latent side that does not divide it', () => {
    expect(() => latentKeep(new Float32Array(10), 8, 2)).toThrow(RangeError)
    expect(() => latentKeep(new Float32Array(64), 8, 3)).toThrow(RangeError)
  })
})

describe('classifier-free guidance', () => {
  it("moves the prior's prediction from the empty prompt's towards the prompt's", () => {
    const predicted = Float32Array.from([2, 4, 1, 1])
    expect([...guidedPrior(predicted, 2, 4)]).toEqual([5, 13])
  })

  it("does the same with the first four of the UNet's eight channels, the variance channels left out", () => {
    const side = 1
    const output = Float32Array.from([
      ...[2, 2, 2, 2, 9, 9, 9, 9],
      ...[1, 1, 1, 1, 9, 9, 9, 9],
    ])
    expect([...guidedNoise(output, 4, side, 4)]).toEqual([5, 5, 5, 5])
  })

  it('refuses outputs of the wrong size', () => {
    expect(() => guidedPrior(new Float32Array(3), 2, 4)).toThrow(RangeError)
    expect(() => guidedNoise(new Float32Array(9), 4, 1, 4)).toThrow(RangeError)
  })
})

describe('keeping the picture outside the area', () => {
  it('takes the kept latents where the area is kept and the generated ones in it, in each channel', () => {
    const keep = Float32Array.from([1, 0])
    const kept = Float32Array.from([1, 1, 2, 2])
    const generated = Float32Array.from([5, 6, 7, 8])
    expect([...blendKept(keep, kept, generated)]).toEqual([1, 6, 2, 8])
  })

  it('refuses latents that are not whole channels of the mask', () => {
    expect(() =>
      blendKept(new Float32Array(2), new Float32Array(3), new Float32Array(3)),
    ).toThrow(RangeError)
  })
})

describe("pixels in MoVQ's range", () => {
  it('maps 0 to 1 onto −1 to 1, and back, clipped', () => {
    expect([...modelPixels(Float32Array.from([0, 0.5, 1]))]).toEqual([-1, 0, 1])
    expect([...picturePixels(Float32Array.from([-2, -1, 0, 1, 3]))]).toEqual([
      0, 0, 0.5, 1, 1,
    ])
  })
})
