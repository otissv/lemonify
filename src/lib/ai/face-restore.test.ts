import { describe, expect, it } from 'vitest'

import {
  FACE_TEMPLATE,
  FaceBlend,
  MIN_FACE_SCORE,
  detectedFaces,
  detectorInput,
  faceAlignment,
  faceInput,
  keptFaces,
} from './face-restore'
import type { Affine, DetectorOutputs, Face } from './face-restore'

const IDENTITY: Affine = [1, 0, 0, 0, 1, 0]

function rgba(width: number, height: number, colour: number[]): Uint8Array {
  const pixels = new Uint8Array(width * height * 4)
  for (let at = 0; at < width * height; at += 1) pixels.set(colour, at * 4)
  return pixels
}

function emptyOutputs(size: number): Record<string, Float32Array> {
  const outputs: Record<string, Float32Array> = {}
  for (const stride of [8, 16, 32]) {
    const anchors = (size / stride) ** 2
    outputs[`cls_${stride}`] = new Float32Array(anchors)
    outputs[`obj_${stride}`] = new Float32Array(anchors)
    outputs[`bbox_${stride}`] = new Float32Array(anchors * 4)
    outputs[`kps_${stride}`] = new Float32Array(anchors * 10)
  }
  return outputs
}

function face(score: number, x: number, y: number, size: number): Face {
  return {
    score,
    box: { x, y, width: size, height: size },
    landmarks: FACE_TEMPLATE,
  }
}

describe('the picture YuNet looks at (AI tools decision 41)', () => {
  it('fits the picture into the square without stretching it, as BGR planes from 0 to 255, with black below and to the right', () => {
    const pixels = rgba(4, 2, [10, 20, 30, 255])
    const { input, scale } = detectorInput(pixels, 4, 2, 8)
    expect(scale).toBe(2)
    expect(input).toHaveLength(3 * 8 * 8)
    expect([input[0], input[64], input[128]]).toEqual([30, 20, 10])
    expect(input[3 * 8 + 7]).toBe(30)
    expect(input[4 * 8]).toBe(0)
  })
})

describe('the faces YuNet finds (decision 43)', () => {
  it("reads a face from its anchor, back in the picture's pixels", () => {
    const outputs = emptyOutputs(64)
    const at = 2 * 8 + 3
    ;(outputs.cls_8 as Float32Array)[at] = 0.81
    ;(outputs.obj_8 as Float32Array)[at] = 1
    ;(outputs.bbox_8 as Float32Array).set(
      [0.5, 0, Math.log(4), Math.log(2)],
      at * 4,
    )
    ;(outputs.kps_8 as Float32Array).set(
      [0, 0, 1, 0, 0.5, 0.5, 0, 1, 1, 1],
      at * 10,
    )
    const faces = detectedFaces(outputs as DetectorOutputs, 64, 2)
    expect(faces).toHaveLength(1)
    const [found] = faces
    expect(found?.score).toBeCloseTo(0.9)
    expect(found?.box).toEqual({
      x: expect.closeTo(6, 5),
      y: expect.closeTo(4, 5),
      width: expect.closeTo(16, 5),
      height: expect.closeTo(8, 5),
    })
    expect(found?.landmarks).toEqual([
      { x: 12, y: 8 },
      { x: 16, y: 8 },
      { x: 14, y: 10 },
      { x: 12, y: 12 },
      { x: 16, y: 12 },
    ])
  })

  it('keeps faces scoring 0.5 or more and leaves out the rest', () => {
    expect(MIN_FACE_SCORE).toBe(0.5)
    const outputs = emptyOutputs(64)
    ;(outputs.cls_16 as Float32Array).set([0.25, 0.24])
    ;(outputs.obj_16 as Float32Array).set([1, 1])
    const faces = detectedFaces(outputs as DetectorOutputs, 64, 1)
    expect(faces.map(({ score }) => score)).toEqual([0.5])
  })

  it('refuses outputs that are missing or the wrong size', () => {
    const outputs = emptyOutputs(64)
    delete outputs.kps_32
    expect(() => detectedFaces(outputs as DetectorOutputs, 64, 1)).toThrow(
      RangeError,
    )
    expect(() =>
      detectedFaces(emptyOutputs(32) as DetectorOutputs, 64, 1),
    ).toThrow(RangeError)
  })

  it('keeps one box per face: the best of boxes that overlap, and not a box lying mostly inside a better one', () => {
    const kept = keptFaces([
      face(0.74, 340, 120, 160),
      face(0.75, 140, 70, 300),
      face(0.6, 150, 80, 300),
      face(0.9, 600, 600, 50),
    ])
    expect(kept.map(({ score }) => score)).toEqual([0.9, 0.75])
  })
})

describe("lining a face up with the model's template (decision 42)", () => {
  it('leaves a face already on the template where it is', () => {
    const matrix = faceAlignment(FACE_TEMPLATE)
    expect(matrix[0]).toBeCloseTo(1)
    expect(matrix[1]).toBeCloseTo(0)
    expect(matrix[2]).toBeCloseTo(0)
    expect(matrix[4]).toBeCloseTo(1)
    expect(matrix[5]).toBeCloseTo(0)
  })

  it('scales and moves a smaller face onto the template', () => {
    const small = FACE_TEMPLATE.map(({ x, y }) => ({
      x: x / 4 + 10,
      y: y / 4 + 20,
    }))
    const [a, b, c, d, e, f] = faceAlignment(small)
    for (const [index, point] of small.entries()) {
      const target = FACE_TEMPLATE[index]
      expect(a * point.x + b * point.y + c).toBeCloseTo(target?.x ?? 0, 3)
      expect(d * point.x + e * point.y + f).toBeCloseTo(target?.y ?? 0, 3)
    }
  })

  it('lines a face up with the template drawn at a smaller size', () => {
    const half = FACE_TEMPLATE.map(({ x, y }) => ({ x: x / 2, y: y / 2 }))
    const [a, b, c, , , f] = faceAlignment(half, 256)
    expect([a, b, c, f]).toEqual(
      [1, 0, 0, 0].map((value) => expect.closeTo(value, 6)),
    )
  })

  it('refuses landmarks that are all in one place', () => {
    const point = { x: 5, y: 5 }
    expect(() => faceAlignment([point, point, point, point, point])).toThrow(
      RangeError,
    )
  })

  it('gives the model RGB planes from -1 to 1', () => {
    const input = faceInput(rgba(4, 4, [255, 0, 51, 255]), 4, 4, IDENTITY, 2)
    expect([...input]).toEqual(
      [1, 1, 1, 1, -1, -1, -1, -1, -0.6, -0.6, -0.6, -0.6].map((value) =>
        expect.closeTo(value, 5),
      ),
    )
  })
})

describe('blending a restored face back (decisions 42 and 45)', () => {
  const white = new Float32Array(3 * 16 * 16).fill(1)

  it('puts the face in, fading over the soft edge, and keeps the transparency and what is outside it', () => {
    const blend = new FaceBlend(
      rgba(20, 20, [100, 100, 100, 7]),
      20,
      20,
      1,
      16,
      4,
    )
    blend.add(IDENTITY, white)
    const result = blend.result()
    const at = (x: number, y: number): number[] => [
      ...result.subarray((y * 20 + x) * 4, (y * 20 + x) * 4 + 4),
    ]
    expect(at(8, 8)).toEqual([255, 255, 255, 7])
    expect(at(1, 8)).toEqual([139, 139, 139, 7])
    expect(at(18, 18)).toEqual([100, 100, 100, 7])
  })

  it('mixes the face with the original by Strength', () => {
    const blend = new FaceBlend(
      rgba(20, 20, [100, 100, 100, 255]),
      20,
      20,
      0.5,
      16,
      4,
    )
    blend.add(IDENTITY, white)
    expect([
      ...blend.result().subarray((8 * 20 + 8) * 4, (8 * 20 + 8) * 4 + 3),
    ]).toEqual([178, 178, 178])
  })

  it('refuses a Strength outside 0 to 1 and a face of the wrong size', () => {
    const pixels = rgba(4, 4, [0, 0, 0, 255])
    expect(() => new FaceBlend(pixels, 4, 4, 1.5, 16, 4)).toThrow(RangeError)
    expect(() =>
      new FaceBlend(pixels, 4, 4, 1, 16, 4).add(IDENTITY, new Float32Array(5)),
    ).toThrow(RangeError)
  })
})
