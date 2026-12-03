import { describe, expect, it } from 'vitest'

import { kernelPixels } from '@/features/render-engine/pictures/filter-kernels'
import { sharpenedPicture } from '@/features/render-engine/pictures/sharpened-picture'
import { Axis, RenderProgram } from '@/features/render-engine/programs'
import type {
  PassNode,
  RenderNode,
} from '@/features/render-engine/render-graph'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

function passes(nodes: ReadonlyArray<RenderNode>): PassNode[] {
  const found: PassNode[] = []
  for (const node of nodes) if (node.kind === 'pass') found.push(node)
  return found
}

const SHARPENING = {
  mask: { weights: [3, 12, 20, 12, 3], scale: 50 },
  flat: 1,
  jagged: 2,
  threshold: 2,
  brightest: 10,
  darkest: 20,
}

describe('a picture sharpened as libvips sharpens one with a sigma, in Lab', () => {
  it('blurs the lightness of the region and a mask’s reach around it, across then down, then sharpens the region by how far each pixel stands out', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const picture = sharpenedPicture(input, SHARPENING)
    expect(picture.drawn).toEqual({ width: 100, height: 80 })
    const region = picture.region({ left: 10, top: 5, width: 20, height: 10 })
    const [lightness, across, down, sharpen] = passes(region.nodes)
    expect(lightness).toMatchObject({
      program: RenderProgram.Lightness,
      inputs: [
        recordedKey('picture', { left: 8, top: 3, width: 24, height: 14 }),
      ],
      width: 24,
      height: 14,
    })
    expect(across).toMatchObject({
      program: RenderProgram.LightnessBlur,
      inputs: [lightness?.key, expect.any(String)],
      uniforms: [Axis.Across, 50, 5, 10, 8, 100],
      width: 20,
      height: 14,
    })
    expect(down).toMatchObject({
      program: RenderProgram.LightnessBlur,
      inputs: [across?.key, across?.inputs[1]],
      uniforms: [Axis.Down, 50, 5, 5, 3, 80],
      width: 20,
      height: 10,
    })
    expect(sharpen).toMatchObject({
      program: RenderProgram.Sharpen,
      inputs: [
        recordedKey('picture', { left: 10, top: 5, width: 20, height: 10 }),
        down?.key,
      ],
      uniforms: [1, 2, 2, 10, 20],
      width: 20,
      height: 10,
    })
  })

  it('reads its mask as an image', () => {
    const input = recordingPicture('picture', { width: 100, height: 80 })
    const region = sharpenedPicture(input, SHARPENING).region({
      left: 0,
      top: 0,
      width: 10,
      height: 10,
    })
    expect(region.nodes).toContainEqual(
      expect.objectContaining({
        kind: 'image',
        source: {
          kind: 'pixels',
          pixels: kernelPixels([3, 12, 20, 12, 3], 5, 1),
        },
      }),
    )
  })
})
