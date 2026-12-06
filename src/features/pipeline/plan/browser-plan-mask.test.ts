import { describe, expect, it } from 'vitest'

import type { Mask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import {
  BROWSER_VERSIONS,
  NO_BROWSER_VERSIONS,
} from '@/features/pipeline/plan/browser-versions'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { MASK_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'

const CANVAS = canvasOfSize(64, 48)
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/preview-copies/sources/image',
  width: 8,
  height: 8,
}

const lookups: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async (id) => (id === SOURCE ? IMAGE : undefined),
  used: async () => undefined,
  painting: async () => undefined,
}

const SHAPED: Mask = {
  density: 70,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'ellipse', centre: [32, 24], radii: [20, 12] },
    },
    { op: 'feather', radius: 3 },
  ],
}
const WITH_IMAGE: Mask = {
  density: 100,
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: SOURCE,
        channel: 'alpha',
        fit: 'inside',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    },
  ],
}

describe('the browser draws a mask layer (masks decision 9)', () => {
  it('draws a mask made from the mask alone', async () => {
    const step = createMaskLayerStep(SHAPED)
    const drawn = await browserPlan(
      { canvas: CANVAS, steps: [step] },
      lookups,
      BROWSER_VERSIONS,
    )

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps).toEqual([
      {
        stepId: step.id,
        step: expect.objectContaining({ kind: 'mask', mask: SHAPED }),
        version: MASK_LAYER_VERSION,
      },
    ])
  })

  it('leaves a mask that reads a library image to the server, and one with no version', async () => {
    const step = createMaskLayerStep(WITH_IMAGE)

    const drawn = await browserPlan(
      { canvas: CANVAS, steps: [step] },
      lookups,
      BROWSER_VERSIONS,
    )
    const none = await browserPlan(
      { canvas: CANVAS, steps: [createMaskLayerStep(SHAPED)] },
      lookups,
      NO_BROWSER_VERSIONS,
    )

    expect(drawn.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: step.id,
    })
    expect(none.start.kind).toBe(BrowserStartKind.Server)
  })
})
