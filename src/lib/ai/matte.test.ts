// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { matteFromOutput, modelInput, modelSize } from './matte.ts'
import type { MatteModelSpec } from './matte.ts'

const SPEC: MatteModelSpec = {
  input: {
    name: 'input_image',
    size: { fit: 'stretch', width: 2, height: 2 },
    mean: [0.5, 0.5, 0.5],
    std: [0.5, 0.5, 0.5],
  },
  output: { name: 'output_image', activation: 'sigmoid' },
}

function rgba(pixels: ReadonlyArray<[number, number, number, number]>) {
  return new Uint8Array(pixels.flat())
}

const DEPTH: MatteModelSpec = {
  input: {
    name: 'pixel_values',
    size: { fit: 'long-side', longSide: 518, multiple: 14 },
    mean: [0.485, 0.456, 0.406],
    std: [0.229, 0.224, 0.225],
  },
  output: { name: 'predicted_depth', activation: 'normalise' },
}

describe('modelSize', () => {
  it('is the fixed size for a model that takes one', () => {
    expect(modelSize(SPEC, 900, 300)).toEqual({ width: 2, height: 2 })
  })

  it("scales the long side to the model's and both sides to its multiple, keeping the proportions (AI tools decision 24)", () => {
    expect(modelSize(DEPTH, 330, 220)).toEqual({ width: 518, height: 350 })
    expect(modelSize(DEPTH, 4000, 3000)).toEqual({ width: 518, height: 392 })
    expect(modelSize(DEPTH, 600, 1200)).toEqual({ width: 266, height: 518 })
  })

  it('never goes below one multiple, however thin the picture', () => {
    expect(modelSize(DEPTH, 5000, 3)).toEqual({ width: 518, height: 14 })
  })
})

describe('modelInput', () => {
  it('lays the picture out as normalised RGB planes at the model size', () => {
    const picture = rgba([
      [255, 0, 0, 255],
      [0, 255, 0, 255],
      [0, 0, 255, 255],
      [255, 255, 255, 255],
    ])
    const tensor = modelInput(picture, 2, 2, SPEC)
    expect(tensor).toHaveLength(12)
    expect([...tensor.slice(0, 4)]).toEqual([1, -1, -1, 1])
    expect([...tensor.slice(4, 8)]).toEqual([-1, 1, -1, 1])
    expect([...tensor.slice(8, 12)]).toEqual([-1, -1, 1, 1])
  })

  it('resizes with bilinear sampling, so a flat colour stays flat', () => {
    const picture = new Uint8Array(4 * 5 * 3).fill(255)
    const tensor = modelInput(picture, 5, 3, SPEC)
    for (const value of tensor) expect(value).toBeCloseTo(1)
  })

  it('lays transparent pixels on mid grey, so their hidden colour does not count', () => {
    const tensor = modelInput(rgba(Array(4).fill([255, 0, 0, 0])), 2, 2, SPEC)
    for (const value of tensor) expect(value).toBeCloseTo(0, 1)
  })
})

describe('modelInput at a size of its own', () => {
  it('lays the picture out at the size modelSize gives', () => {
    const picture = new Uint8Array(4 * 33 * 22).fill(255)
    const size = modelSize(DEPTH, 33, 22)
    expect(modelInput(picture, 33, 22, DEPTH)).toHaveLength(
      3 * size.width * size.height,
    )
  })
})

describe('matteFromOutput', () => {
  it('turns logits into greys at the picture size', () => {
    const output = new Float32Array([20, -20, -20, 20])
    const matte = matteFromOutput(
      output,
      SPEC,
      rgba(Array(4).fill([0, 0, 0, 255])),
      2,
      2,
    )
    expect([...matte]).toEqual([255, 0, 0, 255])
  })

  it('never selects what the layer leaves transparent', () => {
    const output = new Float32Array([20, 20, 20, 20])
    const picture = rgba([
      [0, 0, 0, 255],
      [0, 0, 0, 0],
      [0, 0, 0, 128],
      [0, 0, 0, 255],
    ])
    expect([...matteFromOutput(output, SPEC, picture, 2, 2)]).toEqual([
      255, 0, 128, 255,
    ])
  })

  it('scales the matte up to a larger picture smoothly', () => {
    const output = new Float32Array([20, 20, -20, -20])
    const picture = new Uint8Array(4 * 4 * 4).fill(255)
    const matte = matteFromOutput(output, SPEC, picture, 4, 4)
    expect(matte).toHaveLength(16)
    expect(matte[0]).toBe(255)
    expect(matte[15]).toBe(0)
    expect(matte[4]).toBeGreaterThan(matte[8] ?? 0)
  })

  it('takes values as they are when the model needs no activation', () => {
    const spec: MatteModelSpec = {
      ...SPEC,
      output: { ...SPEC.output, activation: 'none' },
    }
    const output = new Float32Array([1, 0, 0.5, 2])
    const picture = new Uint8Array(16).fill(255)
    expect([...matteFromOutput(output, spec, picture, 2, 2)]).toEqual([
      255, 0, 128, 255,
    ])
  })

  it('stretches values from their lowest to their highest when the model asks, so the nearest is white and the farthest black', () => {
    const spec: MatteModelSpec = {
      ...SPEC,
      output: { ...SPEC.output, activation: 'normalise' },
    }
    const output = new Float32Array([3, 7, 5, 3])
    const picture = new Uint8Array(16).fill(255)
    expect([...matteFromOutput(output, spec, picture, 2, 2)]).toEqual([
      0, 255, 128, 0,
    ])
  })

  it('gives black everywhere when a normalised output is flat', () => {
    const spec: MatteModelSpec = {
      ...SPEC,
      output: { ...SPEC.output, activation: 'normalise' },
    }
    const picture = new Uint8Array(16).fill(255)
    expect([
      ...matteFromOutput(new Float32Array(4).fill(2), spec, picture, 2, 2),
    ]).toEqual([0, 0, 0, 0])
  })

  it("reads a long-side model's output at the size it was given", () => {
    const size = modelSize(DEPTH, 33, 22)
    const output = new Float32Array(size.width * size.height)
    for (let y = 0; y < size.height; y += 1)
      for (let x = 0; x < size.width; x += 1) output[y * size.width + x] = x
    const matte = matteFromOutput(
      output,
      DEPTH,
      new Uint8Array(4 * 33 * 22).fill(255),
      33,
      22,
    )
    expect(matte).toHaveLength(33 * 22)
    expect(matte[0]).toBeLessThan(10)
    expect(matte[32]).toBeGreaterThan(245)
    expect(matte[16]).toBeGreaterThan(120)
    expect(matte[16]).toBeLessThan(135)
  })
})
