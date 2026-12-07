import { describe, expect, it } from 'vitest'

import {
  ColourRangeSchema,
  colourRangeGreys,
  greysOnCanvas,
} from '@/features/masks/colour-range'
import { layerFrame } from '@/features/painting/layer-space'
import { layerSettingsSchema } from '@/features/pipeline/layer'

/** Pixels in a row: red, a darker red, green, and red fully transparent. */
const ROW = new Uint8Array([
  255, 0, 0, 255, 215, 0, 0, 255, 0, 255, 0, 255, 255, 0, 0, 0,
])

describe('Color Range: selecting or masking by colour (masks decision 13)', () => {
  it('takes one to eight sampled colours and a fuzziness of 0 to 200, 40 when not given', () => {
    expect(ColourRangeSchema.parse({ colours: ['#ff0000'] })).toEqual({
      colours: ['#ff0000'],
      fuzziness: 40,
    })
    for (const range of [
      { colours: [] },
      { colours: Array.from({ length: 9 }, () => '#000000') },
      { colours: ['red'] },
      { colours: ['#ff0000'], fuzziness: 201 },
      { colours: ['#ff0000'], fuzziness: -1 },
    ])
      expect(ColourRangeSchema.safeParse(range).success).toBe(false)
  })

  it('shows a pixel fully at a sampled colour, partly as it moves away within the fuzziness, and not past it', () => {
    const greys = colourRangeGreys(ROW, 4, 1, {
      colours: ['#ff0000'],
      fuzziness: 80,
    })

    expect(greys[0]).toBe(255)
    expect(greys[1]).toBeGreaterThan(0)
    expect(greys[1]).toBeLessThan(255)
    expect(greys[2]).toBe(0)
  })

  it('selects only the exact colour at fuzziness 0, takes the nearest of several colours, and leaves transparent pixels out', () => {
    const exact = colourRangeGreys(ROW, 4, 1, {
      colours: ['#ff0000'],
      fuzziness: 0,
    })
    expect([...exact]).toEqual([255, 0, 0, 0])

    const both = colourRangeGreys(ROW, 4, 1, {
      colours: ['#ff0000', '#00ff00'],
      fuzziness: 0,
    })
    expect([...both]).toEqual([255, 0, 255, 0])
  })

  it("lays a layer's greys over the canvas where the layer lies, turned and placed as the layer is", () => {
    const canvas = { width: 4, height: 2 }
    const frame = layerFrame(
      canvas,
      { width: 2, height: 1 },
      layerSettingsSchema.parse({
        fit: 'original',
        anchor: 'northwest',
        x: 2,
        y: 1,
      }),
    )
    const placed = greysOnCanvas(
      {
        greys: new Uint8Array([255, 128]),
        width: 2,
        height: 1,
        left: 0,
        top: 0,
      },
      frame,
      canvas,
    )

    expect([...placed]).toEqual([0, 0, 0, 0, 0, 0, 255, 128])
  })
})
