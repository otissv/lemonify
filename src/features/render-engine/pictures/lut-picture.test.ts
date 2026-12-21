import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import { LutInput } from '@/features/luts/lut-lookup'
import { lutPicture } from '@/features/render-engine/pictures/lut-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const AREA = { left: 8, top: 4, width: 30, height: 20 }
const LUT = identityLut(3)

function input() {
  return recordingPicture('input', { width: 64, height: 48 })
}

describe('a picture looked up in a LUT', () => {
  it('draws each region from that region and the table, each value its 32-bit float', () => {
    const source = input()
    const region = lutPicture(source, {
      lut: LUT,
      path: '/a',
      input: LutInput.Linear,
    }).region(AREA)

    expect(source.asked).toEqual([AREA])
    const [table, pass] = region.nodes
    if (
      table?.kind !== RenderNodeKind.Image ||
      table.source?.kind !== PixelSourceKind.Pixels
    )
      throw new Error('No table.')
    const { data, width, height } = table.source.pixels
    expect(width * height).toBeGreaterThanOrEqual(LUT.values.length)
    const view = new DataView(data.buffer)
    for (const [index, value] of LUT.values.entries())
      expect(view.getFloat32(index * 4, true)).toBe(value)
    expect(pass).toEqual({
      kind: RenderNodeKind.Pass,
      key: region.drawn.key,
      program: RenderProgram.Lut,
      inputs: [recordedKey('input', AREA), table.key],
      uniforms: [3, 3, 1, 0, 0, 0, 1, 1, 1],
      width: 30,
      height: 20,
    })
  })

  it('makes another picture for another LUT or input space', () => {
    const key = (path: string, space: LutInput): string =>
      lutPicture(input(), { lut: LUT, path, input: space }).region(AREA).drawn
        .key

    expect(key('/a', LutInput.Srgb)).toBe(key('/a', LutInput.Srgb))
    expect(key('/a', LutInput.Srgb)).not.toBe(key('/b', LutInput.Srgb))
    expect(key('/a', LutInput.Srgb)).not.toBe(key('/a', LutInput.Linear))
  })
})
