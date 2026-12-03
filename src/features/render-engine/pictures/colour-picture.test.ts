import { describe, expect, it } from 'vitest'

import { colourPicture } from '@/features/render-engine/pictures/colour-picture'
import {
  COLOUR_UNIFORMS,
  ColourOperation,
  RenderProgram,
} from '@/features/render-engine/programs'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const AREA = { left: 8, top: 4, width: 30, height: 20 }

describe('a picture with a Sharp colour step drawn on it', () => {
  it('draws each region from the same region of the picture, the operation and its numbers padded to the program’s uniforms', () => {
    const input = recordingPicture(
      'input',
      { width: 64, height: 48 },
      { width: 128, height: 96 },
    )
    const coloured = colourPicture(input, [ColourOperation.Gamma, 2.2, 1.8])

    expect(coloured.size).toEqual(input.size)
    expect(coloured.drawn).toEqual(input.drawn)
    const region = coloured.region(AREA)
    expect(input.asked).toEqual([AREA])
    const uniforms = Array.from({ length: COLOUR_UNIFORMS }, () => 0)
    uniforms.splice(0, 3, ColourOperation.Gamma, 2.2, 1.8)
    expect(region.nodes).toEqual([
      {
        kind: 'pass',
        key: region.drawn.key,
        program: RenderProgram.Colour,
        inputs: [recordedKey('input', AREA)],
        uniforms,
        width: 30,
        height: 20,
      },
    ])
  })

  it('names a region by what it is drawn from and the numbers, so other numbers make another picture', () => {
    const input = recordingPicture('input', { width: 64, height: 48 })
    const first = colourPicture(input, [ColourOperation.Opacity, 0.5]).region(
      AREA,
    )
    const same = colourPicture(input, [ColourOperation.Opacity, 0.5]).region(
      AREA,
    )
    const other = colourPicture(input, [ColourOperation.Opacity, 0.25]).region(
      AREA,
    )
    expect(same.drawn.key).toBe(first.drawn.key)
    expect(other.drawn.key).not.toBe(first.drawn.key)
  })

  it('refuses more numbers than the program takes', () => {
    const input = recordingPicture('input', { width: 4, height: 4 })
    const numbers = Array.from({ length: COLOUR_UNIFORMS + 1 }, () => 1)
    expect(() => colourPicture(input, numbers)).toThrow(RenderPlanError)
  })
})
