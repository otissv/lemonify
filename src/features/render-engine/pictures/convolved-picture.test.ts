import { describe, expect, it } from 'vitest'

import {
  convolvedPicture,
  fixedBlurredPicture,
  separablyConvolvedPicture,
} from '@/features/render-engine/pictures/convolved-picture'
import { kernelPixels } from '@/features/render-engine/pictures/filter-kernels'
import {
  Axis,
  ColourEncoding,
  RenderProgram,
} from '@/features/render-engine/programs'
import type {
  PassNode,
  RenderNode,
} from '@/features/render-engine/render-graph'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const STRAIGHT = ColourEncoding.Straight
const PREMULTIPLIED = ColourEncoding.Premultiplied

function passes(nodes: ReadonlyArray<RenderNode>): PassNode[] {
  const found: PassNode[] = []
  for (const node of nodes) if (node.kind === 'pass') found.push(node)
  return found
}

const KERNEL = {
  width: 3,
  height: 3,
  weights: [1, 2, 1, 2, 4, 2, 1, 2, 1],
  scale: 16,
  offset: 0,
}

describe('a picture convolved with a kernel, as libvips’ conv convolves one', () => {
  it('is the size it was, read a kernel’s reach around each region', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const picture = convolvedPicture(input, KERNEL)
    expect(picture.drawn).toEqual({ width: 100, height: 80 })
    expect(picture.size).toEqual(input.size)
    picture.region({ left: 10, top: 5, width: 20, height: 10 })
    expect(input.asked).toEqual([{ left: 9, top: 4, width: 22, height: 12 }])
  })

  it('reads its kernel as an image, and says where the region and the texture it reads are', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const region = convolvedPicture(input, KERNEL).region({
      left: 10,
      top: 5,
      width: 20,
      height: 10,
    })
    const [kernel, pass] = region.nodes
    expect(kernel).toMatchObject({
      kind: 'image',
      source: { kind: 'pixels', pixels: kernelPixels(KERNEL.weights, 3, 3) },
    })
    expect(pass).toMatchObject({
      program: RenderProgram.Convolve,
      inputs: [
        recordedKey('picture', { left: 9, top: 4, width: 22, height: 12 }),
        kernel?.key,
      ],
      uniforms: [3, 3, 16, 0, 0, 10, 5, 9, 4, 100, 80],
      width: 20,
      height: 10,
    })
  })

  it('stops what it reads at the picture’s edges, whose pixels the shader repeats', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    convolvedPicture(input, KERNEL).region({
      left: 0,
      top: 70,
      width: 100,
      height: 10,
    })
    expect(input.asked).toEqual([{ left: 0, top: 69, width: 100, height: 11 }])
  })

  it('reaches one pixel further after its centre than before it for an even kernel', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const even = {
      ...KERNEL,
      width: 4,
      weights: [1, 2, 2, 1, 2, 4, 4, 2, 1, 2, 2, 1],
      scale: 24,
    }
    convolvedPicture(input, even).region({
      left: 10,
      top: 5,
      width: 20,
      height: 10,
    })
    expect(input.asked).toEqual([{ left: 8, top: 4, width: 23, height: 12 }])
  })

  it('runs a separable float mask across, then down, in the same pass', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const mask = { weights: [1, 2, 1], scale: 4 }
    const region = separablyConvolvedPicture(input, mask).region({
      left: 10,
      top: 5,
      width: 20,
      height: 10,
    })
    expect(input.asked).toEqual([{ left: 9, top: 4, width: 22, height: 12 }])
    expect(region.nodes[0]).toMatchObject({
      source: { pixels: kernelPixels(mask.weights, 3, 1) },
    })
    expect(passes(region.nodes)[0]?.uniforms).toEqual([
      3, 3, 4, 0, 1, 10, 5, 9, 4, 100, 80,
    ])
  })
})

describe('a picture blurred with a fixed-point mask, as libvips’ vector path blurs an 8-bit one', () => {
  const MASK = { weights: [35, 58, 35], shift: 7 }

  it('runs the mask across, then down, premultiplied in whole levels between', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const region = fixedBlurredPicture(input, MASK).region({
      left: 10,
      top: 5,
      width: 20,
      height: 10,
    })
    const [across, down] = passes(region.nodes)
    expect(across).toMatchObject({
      program: RenderProgram.FixedConvolve,
      uniforms: [Axis.Across, 7, STRAIGHT, PREMULTIPLIED, 10, 9, 100, 3],
      width: 20,
      height: 12,
    })
    expect(down).toMatchObject({
      program: RenderProgram.FixedConvolve,
      uniforms: [Axis.Down, 7, PREMULTIPLIED, STRAIGHT, 5, 4, 80, 3],
      width: 20,
      height: 10,
    })
    expect(down?.inputs[0]).toBe(across?.key)
    expect(across?.inputs[1]).toBe(down?.inputs[1])
    expect(input.asked).toEqual([{ left: 9, top: 4, width: 22, height: 12 }])
  })

  it('reads its weights as an image', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const region = fixedBlurredPicture(input, MASK).region({
      left: 0,
      top: 0,
      width: 10,
      height: 10,
    })
    expect(region.nodes).toContainEqual(
      expect.objectContaining({
        kind: 'image',
        source: { kind: 'pixels', pixels: kernelPixels(MASK.weights, 3, 1) },
      }),
    )
  })
})
