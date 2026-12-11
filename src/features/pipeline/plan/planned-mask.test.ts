import { describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import { plannedMaskOf } from '@/features/pipeline/plan/planned-mask'
import {
  MASK_LAYER_VERSION,
  PICTURE_VERSION,
  PIXEL_LAYER_VERSION,
  STEP_MASK_VERSION,
} from '@/features/render-engine/versions/layer-versions'

const MASK: Mask = {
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

const LAYER: BrowserStep = {
  stepId: 'layer',
  step: { kind: 'layer', ...DEFAULT_LAYER_SETTINGS, path: '/image' },
  version: PIXEL_LAYER_VERSION,
}

function planOf(steps: BrowserStep[]): BrowserRenderPlan {
  return {
    start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(10, 10) },
    steps,
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    depthSteps: [],
    skipped: [],
  }
}

describe("a step's mask as the browser plan has it (masks decision 23)", () => {
  it('finds a mask layer with the images and painting it reads', () => {
    const plan = planOf([
      {
        stepId: 'mask-layer',
        step: {
          kind: 'mask',
          mask: MASK,
          space: { width: 10, height: 10 },
          images: { a: '/a' },
          painting: [],
        },
        version: MASK_LAYER_VERSION,
      },
    ])
    expect(plannedMaskOf(plan, 'mask-layer')).toEqual({
      mask: MASK,
      images: { a: '/a' },
      painting: [],
    })
  })

  it("finds a step's own mask inside a picture of its own, and not a layer with none", () => {
    const masked: BrowserStep = {
      stepId: 'layer',
      step: {
        kind: 'masked',
        mask: { mask: MASK, canvas: { width: 10, height: 10 }, images: {} },
        steps: [LAYER.step],
        stepIds: ['layer'],
      },
      version: STEP_MASK_VERSION,
      inner: [LAYER],
    }
    const plan = planOf([
      {
        stepId: 'picture',
        step: {
          kind: 'embedded-document',
          input: { kind: 'canvas', canvas: canvasOfSize(10, 10) },
          steps: [],
          ...DEFAULT_LAYER_SETTINGS,
        },
        version: PICTURE_VERSION,
        inner: [masked],
      },
    ])
    expect(plannedMaskOf(plan, 'layer')).toEqual({ mask: MASK, images: {} })
    expect(plannedMaskOf(planOf([LAYER]), 'layer')).toBeUndefined()
  })
})
