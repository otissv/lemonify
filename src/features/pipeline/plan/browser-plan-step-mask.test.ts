import { describe, expect, it } from 'vitest'

import type { StepMask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createGroupStep,
  createSharpStep,
  planSteps,
} from '@/features/pipeline/pipeline'
import { AiToolId } from '@/features/ai/ai-tools'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import {
  BROWSER_VERSIONS,
  NO_BROWSER_VERSIONS,
} from '@/features/pipeline/plan/browser-versions'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { STEP_MASK_VERSION } from '@/features/render-engine/versions/layer-versions'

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

const SHAPED: StepMask = {
  density: 70,
  enabled: true,
  pinned: false,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'ellipse', centre: [32, 24], radii: [20, 12] },
    },
  ],
}
const WITH_IMAGE: StepMask = {
  ...SHAPED,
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

describe('the browser draws a step through its own mask (masks decisions 3, 7 and 9)', () => {
  it('draws an effect step and a layer through a mask made from the mask alone, with the step inside', async () => {
    const blur = { ...createSharpStep('blur', { sigma: 2 }), mask: SHAPED }
    const layer = { ...createPixelLayerStep(SOURCE), mask: SHAPED }

    const drawn = await browserPlan(
      { canvas: CANVAS, steps: [blur, layer] },
      lookups,
      BROWSER_VERSIONS,
    )

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps).toEqual([
      {
        stepId: blur.id,
        step: expect.objectContaining({
          kind: 'masked',
          steps: [expect.objectContaining({ op: 'blur' })],
        }),
        version: STEP_MASK_VERSION,
        inner: [
          expect.objectContaining({
            stepId: blur.id,
            version: BROWSER_VERSIONS.sharp.blur,
          }),
        ],
      },
      expect.objectContaining({
        stepId: layer.id,
        version: STEP_MASK_VERSION,
        inner: [
          expect.objectContaining({
            version: BROWSER_VERSIONS.layers['pixel-layer'],
          }),
        ],
      }),
    ])
  })

  it('draws a mask that reads a library image and a step that changes the size (masks decision 23), and leaves every masked step with no version to the server', async () => {
    const blur = { ...createSharpStep('blur', { sigma: 2 }), mask: WITH_IMAGE }
    const resize = { ...createSharpStep('resize', { width: 32 }), mask: SHAPED }
    const plain = { ...createSharpStep('blur', { sigma: 2 }), mask: SHAPED }

    const image = await browserPlan(
      { canvas: CANVAS, steps: [blur] },
      lookups,
      BROWSER_VERSIONS,
    )
    const sized = await browserPlan(
      { canvas: CANVAS, steps: [resize] },
      lookups,
      BROWSER_VERSIONS,
    )
    const none = await browserPlan(
      { canvas: CANVAS, steps: [plain] },
      lookups,
      { ...BROWSER_VERSIONS, stepMask: undefined },
    )
    const nothing = await browserPlan(
      { canvas: CANVAS, steps: [plain] },
      lookups,
      NO_BROWSER_VERSIONS,
    )

    expect(image.start.kind).toBe(BrowserStartKind.Canvas)
    expect(image.steps).toEqual([
      expect.objectContaining({ stepId: blur.id, version: STEP_MASK_VERSION }),
    ])
    expect(sized.start.kind).toBe(BrowserStartKind.Canvas)
    expect(sized.steps).toEqual([
      expect.objectContaining({
        stepId: resize.id,
        version: STEP_MASK_VERSION,
      }),
    ])
    expect(none.start.kind).toBe(BrowserStartKind.Server)
    expect(nothing.start.kind).toBe(BrowserStartKind.Server)
  })

  it('draws a group with a mask, each step in it by its own version', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const layer = createPixelLayerStep(SOURCE)
    const group = { ...createGroupStep([blur, layer]), mask: SHAPED }

    const drawn = await browserPlan(
      { canvas: CANVAS, steps: planSteps({ steps: [group] }) },
      lookups,
      BROWSER_VERSIONS,
    )

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps).toEqual([
      expect.objectContaining({
        stepId: group.id,
        version: STEP_MASK_VERSION,
        inner: [
          expect.objectContaining({
            stepId: blur.id,
            version: BROWSER_VERSIONS.sharp.blur,
          }),
          expect.objectContaining({
            stepId: layer.id,
            version: BROWSER_VERSIONS.layers['pixel-layer'],
          }),
        ],
      }),
    ])
  })

  it("leaves an AI step's masked result to the server", async () => {
    const ai = {
      ...createAiStep({
        tool: AiToolId.Upscale,
        settings: { model: 'm', scale: 4, iterations: 1, tta: false },
      }),
      mask: SHAPED,
    }
    const withResult: PlanLookups = {
      ...lookups,
      aiResultPath: async () => '/api/v1/preview-copies/ai-results/r',
    }

    const drawn = await browserPlan(
      { canvas: CANVAS, steps: [ai] },
      withResult,
      BROWSER_VERSIONS,
    )

    expect(drawn.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: ai.id,
    })
  })
})
