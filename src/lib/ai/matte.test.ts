// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { matteFromOutput, modelInput } from './matte.ts'
import type { MatteModelSpec } from './matte.ts'

const SPEC: MatteModelSpec = {
  input: {
    name: 'input_image',
    width: 2,
    height: 2,
    mean: [0.5, 0.5, 0.5],
    std: [0.5, 0.5, 0.5],
  },
  output: { name: 'output_image', activation: 'sigmoid' },
}

function rgba(pixels: ReadonlyArray<[number, number, number, number]>) {
  return new Uint8Array(pixels.flat())
}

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
})
