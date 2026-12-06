import { describe, expect, it } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { transferredMask } from '@/features/masks/mask-transfer'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'

const CANVAS = canvasOfSize(40, 20)
const HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a91'
const SHAPED: Mask = {
  density: 80,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
  ],
}
const MASK_STROKE: Stroke = {
  tool: 'fill',
  id: HEAD,
  colour: '#ffffff',
  opacity: 100,
  outline: [
    [0, 0],
    [10, 0],
    [10, 10],
  ],
  clip: [
    [0, 0],
    [40, 0],
    [40, 20],
    [0, 20],
  ],
}
const PAINTED: Mask = {
  density: 100,
  painting: { head: HEAD, count: 1 },
  steps: [{ op: 'painting' }],
}
const reads = {
  strokeChain: async (head: string) =>
    head === HEAD ? [{ stroke: MASK_STROKE }] : [],
  imageSize: async () => undefined,
}

describe('moving or copying a mask to another step (masks decisions 13 and 17)', () => {
  it('copies a mask over the canvas to another step over the canvas as it is, painting and all', async () => {
    const blur = { ...createSharpStep('blur', {}), mask: asStepMask(PAINTED) }
    const negate = createSharpStep('negate', {})

    const mask = await transferredMask(
      reads,
      createPipeline(CANVAS, [blur, negate]),
      blur.id,
      negate.id,
    )

    expect(mask).toEqual(asStepMask(PAINTED))
  })

  it('keeps a mask where it shows on the canvas when the other step lies elsewhere, carrying it whole', async () => {
    const from = { ...createPixelLayerStep(), x: 10, mask: asStepMask(SHAPED) }
    const to = createPixelLayerStep()

    const mask = await transferredMask(
      reads,
      createPipeline(CANVAS, [from, to]),
      from.id,
      to.id,
    )

    expect(mask).toEqual({
      density: 100,
      enabled: true,
      pinned: false,
      steps: [
        {
          op: 'shape',
          mode: 'add',
          strength: 100,
          shape: {
            kind: 'mask',
            mask: {
              mask: SHAPED,
              canvas: { width: 40, height: 20 },
              over: [
                [10, 0],
                [50, 0],
                [50, 20],
                [10, 20],
              ],
            },
          },
        },
      ],
    })
  })

  it("lies a layer's mask over the canvas when the other step is not a layer", async () => {
    const from = { ...createPixelLayerStep(), x: 10, mask: asStepMask(PAINTED) }
    const blur = createSharpStep('blur', {})

    const mask = await transferredMask(
      reads,
      createPipeline(CANVAS, [from, blur]),
      from.id,
      blur.id,
    )

    expect(mask).toMatchObject({
      pinned: false,
      steps: [
        {
          shape: {
            mask: {
              mask: PAINTED,
              painting: [MASK_STROKE],
              over: [
                [10, 0],
                [50, 0],
                [50, 20],
                [10, 20],
              ],
            },
          },
        },
      ],
    })
  })

  it("copies a mask layer's mask onto a step, and refuses the step itself or one with no mask", async () => {
    const maskLayer = createMaskLayerStep(SHAPED)
    const blur = createSharpStep('blur', {})
    const pipeline = createPipeline(CANVAS, [maskLayer, blur])

    expect(
      await transferredMask(reads, pipeline, maskLayer.id, blur.id),
    ).toEqual(asStepMask(SHAPED))
    await expect(
      transferredMask(reads, pipeline, blur.id, maskLayer.id),
    ).rejects.toThrow(/has no mask/)
    await expect(
      transferredMask(reads, pipeline, maskLayer.id, maskLayer.id),
    ).rejects.toThrow(/another step/)
  })
})
