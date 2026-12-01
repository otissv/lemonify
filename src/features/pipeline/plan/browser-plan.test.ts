import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { createImageLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PlanStep } from '@/features/pipeline/pipeline'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import {
  BROWSER_VERSIONS,
  NO_BROWSER_VERSIONS,
} from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'
import { aiStandIn } from '@/features/ai/ai-stand-ins'
import type { BrowserVersion } from '@/features/render-engine/browser-version'

/** Twice the preview size, so the browser draws it at half its size. */
const CANVAS = canvasOfSize(5120, 2560)
const HALF = 0.5
const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/preview-copies/sources/image',
  width: 800,
  height: 600,
}
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

/** A browser version the tests give a step; what it draws is the engines' business (sections 5 and 6). */
const DRAWN: BrowserVersion = { passes: () => [] }

function versions(
  sharp: ReadonlyArray<string>,
  more: Partial<Omit<BrowserVersions, 'sharp'>> = {},
): BrowserVersions {
  const entries: Record<string, BrowserVersion> = {}
  for (const op of sharp) entries[op] = DRAWN
  return { ...NO_BROWSER_VERSIONS, sharp: entries, ...more }
}

function lookups(results: Record<string, string> = {}): PlanLookups {
  return {
    aiResultPath: async (key) => results[key],
    source: async (id) => (id === 'image' ? IMAGE : undefined),
    used: async () => undefined,
    painting: async () => undefined,
  }
}

function plan(
  steps: ReadonlyArray<PlanStep>,
  given: BrowserVersions,
  found = lookups(),
) {
  return browserPlan({ canvas: CANVAS, steps }, found, given)
}

describe('the browser’s plan of what it draws (decisions 5 to 8 and 14 of the browser preview to-do)', () => {
  it('draws a blank canvas itself, at the preview scale', async () => {
    const drawn = await plan([], NO_BROWSER_VERSIONS)
    expect(drawn.scale).toBe(HALF)
    expect(drawn.start).toEqual({
      kind: BrowserStartKind.Canvas,
      canvas: CANVAS,
    })
    expect(drawn.steps).toEqual([])
  })

  it('has no browser version of any step yet, so the server draws every step for now', () => {
    expect(BROWSER_VERSIONS).toEqual(NO_BROWSER_VERSIONS)
  })

  it('draws every step in the browser when each has a browser version, with its pixel options scaled', async () => {
    const blur = createSharpStep('blur', { sigma: 4 })
    const flip = createSharpStep('flip')

    const drawn = await plan([blur, flip], versions(['blur', 'flip']))

    expect(drawn.start).toEqual({
      kind: BrowserStartKind.Canvas,
      canvas: CANVAS,
    })
    expect(drawn.steps).toEqual([
      {
        stepId: blur.id,
        step: { ...blur, options: { sigma: 2 } },
        version: DRAWN,
      },
      { stepId: flip.id, step: flip, version: DRAWN },
    ])
  })

  it('fetches the server’s picture through the last step with no browser version, and draws the steps after it (decision 5)', async () => {
    const blur = createSharpStep('blur', { sigma: 4 })
    const median = createSharpStep('median', { size: 3 })
    const flip = createSharpStep('flip')
    const given = versions(['blur', 'flip'])

    const drawn = await plan([blur, median, flip], given)

    const through = await planPipeline(CANVAS, [blur, median], lookups(), {
      standIn: aiStandIn,
    })
    expect(drawn.start).toEqual({
      kind: BrowserStartKind.Server,
      throughStepId: median.id,
      key: await planKey(through),
    })
    expect(drawn.steps.map(({ stepId }) => stepId)).toEqual([flip.id])
  })

  it('leaves a step that cannot be scaled to the server even when the browser can draw it', async () => {
    const convolve = createSharpStep('convolve', {
      width: 3,
      height: 3,
      kernel: [0, 0, 0, 0, 1, 0, 0, 0, 0],
    })
    const flip = createSharpStep('flip')

    const drawn = await plan([convolve, flip], versions(['convolve', 'flip']))

    expect(drawn.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: convolve.id,
    })
    expect(drawn.steps.map(({ stepId }) => stepId)).toEqual([flip.id])
  })

  it('draws an AI step that has not run by its stand-in, and the steps above it, saying it waits (decisions 6 and 7)', async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const standIn: BrowserVersion = { passes: () => [] }

    const drawn = await plan(
      [ai, flip],
      versions(['flip'], { aiStandIn: standIn }),
    )

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps).toEqual([
      { stepId: ai.id, step: { kind: 'scale', factor: 4 }, version: standIn },
      { stepId: flip.id, step: flip, version: DRAWN },
    ])
    expect(drawn.pending.map(({ step }) => step.id)).toEqual([ai.id])
    expect(drawn.standIns).toEqual([ai.id])
  })

  it('starts from the AI result, as its preview copy, once there is one', async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const key = await renderKey(
      (await planPipeline(CANVAS, [], lookups())).baseKey,
      [ai],
    )
    const result = '/api/preview-copies/results/result'

    const drawn = await plan(
      [ai, flip],
      versions(['flip']),
      lookups({ [key]: result }),
    )

    expect(drawn.start).toEqual({ kind: BrowserStartKind.Image, path: result })
    expect(drawn.steps.map(({ stepId }) => stepId)).toEqual([flip.id])
    expect(drawn.pending).toEqual([])
  })

  it('places a layer at the preview scale, from the image the browser fetched', async () => {
    const layer = { ...createImageLayerStep('image'), x: 100, y: -40 }

    const drawn = await plan(
      [layer],
      versions([], { layers: { 'image-layer': DRAWN } }),
    )

    expect(drawn.steps).toEqual([
      {
        stepId: layer.id,
        step: {
          kind: 'layer',
          path: IMAGE.path,
          ...DEFAULT_LAYER_SETTINGS,
          x: 50,
          y: -20,
        },
        version: DRAWN,
      },
    ])
  })

  it('draws a picture of its own only when the browser can draw it and every step in it, scaled', async () => {
    const blur = createSharpStep('blur', { sigma: 4 })
    const embedded = createEmbeddedDocumentStep([blur])
    const pictures = { 'embedded-document': DRAWN }

    const drawn = await plan([embedded], versions(['blur'], { pictures }))
    const without = await plan([embedded], versions([], { pictures }))

    expect(drawn.steps).toMatchObject([
      {
        stepId: embedded.id,
        step: {
          kind: 'embedded-document',
          steps: [{ ...blur, options: { sigma: 2 } }],
        },
      },
    ])
    expect(without.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: embedded.id,
    })
  })

  it('reports the steps left out, as the server does', async () => {
    const extract = createSharpStep('extract')
    const drawn = await plan([extract], NO_BROWSER_VERSIONS)
    expect(drawn.skipped.map(({ stepId }) => stepId)).toEqual([extract.id])
  })
})
