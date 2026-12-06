import { describe, expect, it } from 'vitest'

import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { canvasClip, layerFrame } from '@/features/painting/layer-space'
import type { Stroke } from '@/features/painting/stroke'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createPipeline } from '@/features/pipeline/pipeline'

import {
  FULL_CLIP,
  appliedMaskStroke,
} from '@/features/masks/applied-mask-stroke'

const IMAGE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a41'
const STROKE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a42'
const MASK_HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a43'
const CANVAS = canvasOfSize(40, 20)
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

const deps = {
  strokeChain: async (head: string) =>
    head === MASK_HEAD ? [{ stroke: MASK_STROKE }] : [],
  imageSize: async (id: string) =>
    id === IMAGE ? { width: 80, height: 20 } : undefined,
}

describe('the stroke that applies a mask (masks decision 15)', () => {
  it("carries the layer's mask and the canvas, over all of the layer", async () => {
    const layer = { ...createPixelLayerStep(IMAGE), mask: asStepMask(SHAPED) }

    const stroke = await appliedMaskStroke(
      deps,
      createPipeline(CANVAS, [layer]),
      layer.id,
      STROKE,
    )

    expect(stroke).toEqual({
      tool: 'clear',
      id: STROKE,
      clip: FULL_CLIP,
      mask: { mask: SHAPED, canvas: { width: 40, height: 20 } },
    })
  })

  it("carries its painting's strokes whole", async () => {
    const layer = { ...createPixelLayerStep(IMAGE), mask: asStepMask(PAINTED) }

    const stroke = await appliedMaskStroke(
      deps,
      createPipeline(CANVAS, [layer]),
      layer.id,
      STROKE,
    )

    expect(stroke).toMatchObject({ mask: { painting: [MASK_STROKE] } })
  })

  it('says where the canvas lay on the layer for a mask pinned to it', async () => {
    const layer = {
      ...createPixelLayerStep(IMAGE),
      x: 7,
      scale: 50,
      mask: asStepMask(SHAPED, true),
    }

    const stroke = await appliedMaskStroke(
      deps,
      createPipeline(CANVAS, [layer]),
      layer.id,
      STROKE,
    )

    const frame = layerFrame(
      CANVAS,
      { width: 80, height: 20 },
      layerSettingsOf(layer),
    )
    expect(stroke).toMatchObject({ mask: { over: canvasClip(CANVAS, frame) } })
  })

  it('refuses a mask whose painting is not all stored', async () => {
    const layer = {
      ...createPixelLayerStep(IMAGE),
      mask: asStepMask({ ...PAINTED, painting: { head: MASK_HEAD, count: 2 } }),
    }

    await expect(
      appliedMaskStroke(
        deps,
        createPipeline(CANVAS, [layer]),
        layer.id,
        STROKE,
      ),
    ).rejects.toThrow(/painting/)
  })

  it('makes none for a step with no mask, or no pixel layer', async () => {
    const layer = createPixelLayerStep(IMAGE)

    expect(
      await appliedMaskStroke(
        deps,
        createPipeline(CANVAS, [layer]),
        layer.id,
        STROKE,
      ),
    ).toBeUndefined()
    expect(
      await appliedMaskStroke(deps, createPipeline(CANVAS, []), 'gone', STROKE),
    ).toBeUndefined()
  })
})
