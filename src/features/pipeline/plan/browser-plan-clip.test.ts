import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep, planSteps } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import { BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { CLIP_VERSION } from '@/features/render-engine/versions/layer-versions'

const CANVAS = canvasOfSize(64, 48)
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/v1/preview-copies/images/image',
  width: 8,
  height: 8,
}

const lookups: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async (id) => (id === SOURCE ? IMAGE : undefined),
  used: async () => undefined,
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}

function clipped<Step extends object>(step: Step): Step & { clipped: true } {
  return { ...step, clipped: true }
}

function drawn(steps: PipelineStep[], versions = BROWSER_VERSIONS) {
  return browserPlan(
    { canvas: CANVAS, steps: planSteps({ steps }) },
    lookups,
    versions,
  )
}

describe('the browser draws steps clipped to a layer (masks decision 14)', () => {
  it('draws the base and the clipped steps, each by its own version', async () => {
    const base = createPixelLayerStep(SOURCE)
    const blur = clipped(createSharpStep('blur', { sigma: 2 }))

    const plan = await drawn([base, blur])

    expect(plan.start.kind).toBe(BrowserStartKind.Canvas)
    expect(plan.steps).toEqual([
      {
        stepId: base.id,
        step: expect.objectContaining({ kind: 'clipped' }),
        version: CLIP_VERSION,
        base: [
          expect.objectContaining({
            stepId: base.id,
            version: BROWSER_VERSIONS.layers['pixel-layer'],
          }),
        ],
        inner: [
          expect.objectContaining({
            stepId: blur.id,
            version: BROWSER_VERSIONS.sharp.blur,
          }),
        ],
      },
    ])
  })

  it('draws a clip whose steps change the size (masks decision 23), and leaves one with no version to the server', async () => {
    const base = createPixelLayerStep(SOURCE)
    const resize = clipped(createSharpStep('resize', { width: 32 }))
    const blur = clipped(createSharpStep('blur', { sigma: 2 }))

    const sized = await drawn([base, resize])
    const none = await drawn([base, blur], {
      ...BROWSER_VERSIONS,
      clip: undefined,
    })

    expect(sized.start.kind).toBe(BrowserStartKind.Canvas)
    expect(sized.steps).toEqual([
      expect.objectContaining({ version: CLIP_VERSION }),
    ])
    expect(none.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: base.id,
    })
  })
})
