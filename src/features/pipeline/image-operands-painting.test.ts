import { describe, expect, it } from 'vitest'

import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  remapStepSources,
  stepOperandSourceIds,
} from '@/features/pipeline/image-operands'

const IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a31'
const MASK_IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a32'
const HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a33'

describe("the library images the masks a layer's painting carries read (masks decision 16)", () => {
  const layer = {
    ...createPixelLayerStep(IMAGE),
    painting: { head: HEAD, count: 1, sources: [MASK_IMAGE] },
  }

  it("are the layer's own, after its image", () => {
    expect(stepOperandSourceIds(layer)).toEqual([IMAGE, MASK_IMAGE])
  })

  it('are renamed with the layer', () => {
    const ids = new Map([
      [IMAGE, 'new-image'],
      [MASK_IMAGE, 'new-mask'],
    ])

    expect(remapStepSources(layer, ids)).toMatchObject({
      sourceId: 'new-image',
      painting: { sources: ['new-mask'] },
    })
  })
})
