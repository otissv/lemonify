import { describe, expect, it } from 'vitest'

import { HIDE_ALL, REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import type { MaskStep } from '@/features/masks/mask'
import { maskWithAddedPart } from '@/features/masks/mask-parts'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'

const PART: MaskStep = {
  op: 'image',
  mode: 'add',
  strength: 100,
  image: {
    sourceId: '00000000-0000-4000-8000-000000000001',
    channel: 'brightness',
    fit: 'original',
    anchor: 'northwest',
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
  },
}

describe('maskWithAddedPart', () => {
  it('gives a layer with no mask one that hides everything but the part (AI tools decision 5)', () => {
    const layer = createPixelLayerStep()
    expect(maskWithAddedPart(layer, PART)).toEqual(
      asStepMask({ ...HIDE_ALL, steps: [PART] }),
    )
  })

  it("adds the part to the end of a step's own mask, keeping its switch and pin", () => {
    const layer = {
      ...createPixelLayerStep(),
      mask: { ...asStepMask(REVEAL_ALL, true), enabled: false },
    }
    expect(maskWithAddedPart(layer, PART)).toEqual({
      ...layer.mask,
      steps: [...REVEAL_ALL.steps, PART],
    })
  })

  it("adds the part to a mask layer's mask", () => {
    const step = createMaskLayerStep(REVEAL_ALL)
    expect(maskWithAddedPart(step, PART)).toEqual(
      asStepMask({ ...REVEAL_ALL, steps: [...REVEAL_ALL.steps, PART] }),
    )
  })
})
