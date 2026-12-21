import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { loadedMaskShape } from '@/features/masks/loaded-mask-shape'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { InvalidChangeError } from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createMaskLayerStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'

const CANVAS = canvasOfSize(40, 20)
const MASK_HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a51'
const SHAPED: Mask = {
  density: 100,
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
  id: MASK_HEAD,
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
  painting: { head: MASK_HEAD, count: 1 },
  steps: [{ op: 'painting' }],
}
const reads = {
  strokeChain: async (head: string) =>
    head === MASK_HEAD ? [{ stroke: MASK_STROKE }] : [],
  imageSize: async () => undefined,
}

describe('a mask loaded as a selection (masks decision 16)', () => {
  it("carries the layer's own mask as it is, in the layer's coordinates", async () => {
    const layer = { ...createPixelLayerStep(), mask: asStepMask(SHAPED) }

    const shape = await loadedMaskShape(
      reads,
      createPipeline(CANVAS, [layer]),
      layer.id,
      layer.id,
    )

    expect(shape).toEqual({
      kind: 'mask',
      mask: { mask: SHAPED, canvas: { width: 40, height: 20 } },
    })
  })

  it('lies a mask over the canvas where the canvas is on the layer', async () => {
    const layer = { ...createPixelLayerStep(), x: 10 }
    const maskLayer = createMaskLayerStep(SHAPED)

    const shape = await loadedMaskShape(
      reads,
      createPipeline(CANVAS, [layer, maskLayer]),
      maskLayer.id,
      layer.id,
    )

    expect(shape).toMatchObject({
      kind: 'mask',
      mask: {
        over: [
          [-10, 0],
          [30, 0],
          [30, 20],
          [-10, 20],
        ],
      },
    })
  })

  it("lies another layer's mask where that layer is, on this one", async () => {
    const target = createPixelLayerStep()
    const other = {
      ...createPixelLayerStep(),
      x: 10,
      mask: asStepMask(SHAPED),
    }

    const shape = await loadedMaskShape(
      reads,
      createPipeline(CANVAS, [target, other]),
      other.id,
      target.id,
    )

    expect(shape).toMatchObject({
      mask: {
        over: [
          [10, 0],
          [50, 0],
          [50, 20],
          [10, 20],
        ],
      },
    })
  })

  it("carries the strokes of the mask's painting whole, and an effect step's mask too", async () => {
    const layer = createPixelLayerStep()
    const blur = { ...createSharpStep('blur', {}), mask: asStepMask(PAINTED) }

    const shape = await loadedMaskShape(
      reads,
      createPipeline(CANVAS, [layer, blur]),
      blur.id,
      layer.id,
    )

    expect(shape).toMatchObject({
      mask: { mask: PAINTED, painting: [MASK_STROKE] },
    })
  })

  it('refuses a step with no mask, a target that is not a pixel layer, and a mask following a layer whose size is not known here', async () => {
    const layer = createPixelLayerStep()
    const bare = createSharpStep('blur', {})
    const embedded = {
      ...createEmbeddedDocumentStep([createPixelLayerStep()]),
      mask: asStepMask(REVEAL_ALL),
    }
    const pipeline = createPipeline(CANVAS, [layer, bare, embedded])

    await expect(
      loadedMaskShape(reads, pipeline, bare.id, layer.id),
    ).rejects.toThrow(/has no mask/)
    await expect(
      loadedMaskShape(reads, pipeline, layer.id, bare.id),
    ).rejects.toThrow(InvalidChangeError)
    await expect(
      loadedMaskShape(reads, pipeline, embedded.id, layer.id),
    ).rejects.toThrow(/Pin that mask to the canvas/)
  })
})
