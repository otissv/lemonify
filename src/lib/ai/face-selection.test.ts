import { describe, expect, it } from 'vitest'

import type { Face } from './face-restore'
import {
  FACE_COVER_GROWTH,
  faceCover,
  faceRegions,
  findFaces,
} from './face-selection'
import type { FaceFinder } from './face-selection'

function face(x: number, y: number, size: number, score = 0.9): Face {
  return { score, box: { x, y, width: size, height: size }, landmarks: [] }
}

function opaque(width: number, height: number): Uint8Array {
  return new Uint8Array(width * height * 4).fill(255)
}

describe('faceRegions (AI tools decision 51)', () => {
  it('looks at a picture no larger than the smallest tile only as a whole', () => {
    expect(faceRegions(300, 200)).toEqual([
      { left: 0, top: 0, width: 300, height: 200 },
    ])
  })

  it('adds overlapping 640 and 320 pixel tiles that cover the whole picture', () => {
    const regions = faceRegions(1000, 500)
    expect(regions[0]).toEqual({ left: 0, top: 0, width: 1000, height: 500 })
    for (const tile of [640, 320]) {
      const tiles = regions.filter(
        (region) =>
          region !== regions[0] &&
          Math.max(region.width, region.height) === tile,
      )
      expect(tiles.length).toBeGreaterThan(1)
      for (const region of tiles) {
        expect(region.left + region.width).toBeLessThanOrEqual(1000)
        expect(region.top + region.height).toBeLessThanOrEqual(500)
      }
      for (const [x, y] of [
        [0, 0],
        [999, 499],
        [500, 250],
      ])
        expect(
          tiles.some(
            (region) =>
              x >= region.left &&
              x < region.left + region.width &&
              y >= region.top &&
              y < region.top + region.height,
          ),
        ).toBe(true)
    }
    const across = regions.filter(
      (region) => region.width === 320 && region.top === 0,
    )
    expect(across[1]?.left).toBe(240)
  })

  it('makes no 640 tiles for a picture no larger than 640', () => {
    const regions = faceRegions(600, 900)
    expect(regions.some((region) => region.width === 640)).toBe(false)
    expect(regions.some((region) => region.height === 640)).toBe(true)
  })
})

describe('findFaces (AI tools decision 51)', () => {
  it('gives each region its own pixels and moves what it finds into the picture, one box per face', async () => {
    const width = 700
    const height = 400
    const pixels = opaque(width, height)
    pixels.fill(7, 0, 4)
    const seen: string[] = []
    const find: FaceFinder = async (region, regionWidth, regionHeight) => {
      seen.push(`${regionWidth}x${regionHeight}:${region[0]}`)
      expect(region).toHaveLength(regionWidth * regionHeight * 4)
      return [face(10, 10, 20)]
    }
    const faces = await findFaces(pixels, width, height, find)
    expect(seen[0]).toBe('700x400:7')
    expect(seen).toHaveLength(faceRegions(width, height).length)
    const at = new Set(faces.map(({ box }) => `${box.x},${box.y}`))
    expect(at.has('10,10')).toBe(true)
    expect(faces.length).toBe(at.size)
    expect(faces.length).toBeLessThan(seen.length)
  })

  it('stops between regions once cancelled', async () => {
    let calls = 0
    let cancelled = false
    await expect(
      findFaces(
        opaque(1000, 1000),
        1000,
        1000,
        async () => {
          calls += 1
          cancelled = true
          return []
        },
        () => cancelled,
      ),
    ).rejects.toThrow('cancelled')
    expect(calls).toBe(1)
  })
})

describe('faceCover (AI tools decision 53)', () => {
  it('whitens an ellipse a quarter larger than each box, fading at its edge, and leaves the rest black', () => {
    const width = 100
    const height = 100
    const greys = faceCover(
      [face(40, 40, 20)],
      opaque(width, height),
      width,
      height,
    )
    const at = (x: number, y: number): number => greys[y * width + x] ?? -1
    expect(at(50, 50)).toBe(255)
    expect(at(41, 50)).toBe(255)
    const edge = 50 + Math.floor(10 * FACE_COVER_GROWTH) - 1
    expect(at(edge, 50)).toBeGreaterThan(0)
    expect(at(edge, 50)).toBeLessThan(255)
    expect(at(50 + Math.ceil(10 * FACE_COVER_GROWTH) + 1, 50)).toBe(0)
    expect(at(41, 41)).toBeLessThan(255)
    expect(at(5, 5)).toBe(0)
  })

  it('keeps the brighter cover where faces overlap', () => {
    const greys = faceCover(
      [face(0, 0, 20), face(10, 0, 20)],
      opaque(40, 20),
      40,
      20,
    )
    expect(greys[10 * 40 + 15]).toBe(255)
  })

  it("times the cover by the layer's own opacity, so what is transparent is never selected", () => {
    const pixels = opaque(10, 10)
    for (let at = 3; at < pixels.length; at += 4) pixels[at] = 0
    pixels[(5 * 10 + 5) * 4 + 3] = 128
    const greys = faceCover([face(0, 0, 10)], pixels, 10, 10)
    expect(greys[5 * 10 + 5]).toBe(128)
    expect(greys[5 * 10 + 4]).toBe(0)
  })

  it('gives an all black plane for no faces', () => {
    expect(faceCover([], opaque(4, 4), 4, 4).every((grey) => grey === 0)).toBe(
      true,
    )
  })
})
