import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createSharpStep,
  PipelineStepKind,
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
import { AI_STAND_IN_VERSION } from '@/features/render-engine/versions/sharp/geometry-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'
import { aiStandIn } from '@/features/ai/ai-stand-ins'
import type {
  BrowserVersion,
  StrokeVersion,
} from '@/features/render-engine/browser-version'
import {
  CLONE_VERSION,
  HEAL_VERSION,
} from '@/features/render-engine/versions/sampled-versions'
import {
  ERASER_VERSION,
  AREA_VERSION,
  CLEAR_VERSION,
  PAINT_VERSION,
  SMUDGE_VERSION,
} from '@/features/render-engine/versions/stroke-versions'
import { createLutStep } from '@/features/luts/lut-step'
import { LUT_VERSION } from '@/features/render-engine/versions/lut-version'

/** Larger than the old 2560 px preview size, which the browser draws at full size (decision 27). */
const CANVAS = canvasOfSize(5120, 2560)
const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/v1/preview-copies/images/image',
  width: 800,
  height: 600,
}
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

/** A browser version the tests give a step; what it draws is the engines' business (sections 5 and 6). */
const DRAWN: BrowserVersion = {
  draw: (_step, input) => input,
}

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
    lut: async () => undefined,
    depth: async () => undefined,
  }
}

function plan(
  steps: ReadonlyArray<PlanStep>,
  given: BrowserVersions,
  found = lookups(),
) {
  return browserPlan({ canvas: CANVAS, steps }, found, given)
}

describe('the browser’s plan of what it draws (decisions 5 to 8 and 27 of the browser preview to-do)', () => {
  it('draws a blank canvas itself', async () => {
    const drawn = await plan([], NO_BROWSER_VERSIONS)
    expect(drawn.start).toEqual({
      kind: BrowserStartKind.Canvas,
      canvas: CANVAS,
    })
    expect(drawn.steps).toEqual([])
  })

  it('draws layers, pictures of their own and the Sharp steps of section 6 in the browser, leaving the rest to the server', () => {
    expect(Object.keys(BROWSER_VERSIONS.sharp).sort()).toEqual([
      'blur',
      'convolve',
      'extend',
      'extract',
      'flip',
      'flop',
      'gamma',
      'grayscale',
      'greyscale',
      'linear',
      'modulate',
      'negate',
      'opacity',
      'recomb',
      'resize',
      'rotate',
      'scale',
      'sharpen',
      'threshold',
      'tint',
    ])
    expect(BROWSER_VERSIONS.aiStandIn).toBe(AI_STAND_IN_VERSION)
    expect(Object.keys(BROWSER_VERSIONS.layers).sort()).toEqual([
      'colour-layer',
      'gradient-layer',
      'input-layer',
      'pixel-layer',
    ])
    expect(Object.keys(BROWSER_VERSIONS.pictures).sort()).toEqual([
      'document-layer',
      'embedded-document',
      'workflow-layer',
    ])
  })

  it('draws every step in the browser when each has a browser version, with its options at full size for the version to draw at any level', async () => {
    const blur = createSharpStep('blur', { sigma: 4 })
    const flip = createSharpStep('flip')

    const drawn = await plan([blur, flip], versions(['blur', 'flip']))

    expect(drawn.start).toEqual({
      kind: BrowserStartKind.Canvas,
      canvas: CANVAS,
    })
    expect(drawn.steps).toEqual([
      { stepId: blur.id, step: blur, version: DRAWN },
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

  it('draws a step the browser can draw whatever its options, as its version draws a smaller view (decision 26)', async () => {
    const convolve = createSharpStep('convolve', {
      width: 3,
      height: 3,
      kernel: [0, 0, 0, 0, 1, 0, 0, 0, 0],
    })
    const flip = createSharpStep('flip')

    const drawn = await plan([convolve, flip], versions(['convolve', 'flip']))

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps.map(({ stepId }) => stepId)).toEqual([
      convolve.id,
      flip.id,
    ])
  })

  it('leaves a step to the server when its version turns its options down, and draws the steps after it (decision 31)', async () => {
    const choosy: BrowserVersion = {
      draw: (_step, input) => input,
      accepts: (step) =>
        step.kind !== PipelineStepKind.Sharp || step.options.sigma !== 99,
    }
    const plain = createSharpStep('blur', { sigma: 4 })
    const refused = createSharpStep('blur', { sigma: 99 })
    const flip = createSharpStep('flip')
    const given = {
      ...versions(['flip']),
      sharp: { blur: choosy, flip: DRAWN },
    }

    const drawn = await plan([plain, refused, flip], given)
    const accepted = await plan([plain, flip], given)

    expect(drawn.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: refused.id,
    })
    expect(drawn.steps.map(({ stepId }) => stepId)).toEqual([flip.id])
    expect(accepted.start.kind).toBe(BrowserStartKind.Canvas)
    expect(accepted.steps.map(({ stepId }) => stepId)).toEqual([
      plain.id,
      flip.id,
    ])
  })

  it('draws an AI step that has not run by its stand-in, and the steps above it, saying it waits (decisions 6 and 7)', async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const standIn: BrowserVersion = {
      draw: (_step, input) => input,
    }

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
    const result = '/api/v1/preview-copies/ai-results/result'

    const drawn = await plan(
      [ai, flip],
      versions(['flip']),
      lookups({ [key]: result }),
    )

    expect(drawn.start).toEqual({ kind: BrowserStartKind.Image, path: result })
    expect(drawn.steps.map(({ stepId }) => stepId)).toEqual([flip.id])
    expect(drawn.pending).toEqual([])
  })

  it('draws a layer from the image the browser fetched, placed by its full-size settings', async () => {
    const layer = { ...createPixelLayerStep('image'), x: 100, y: -40 }

    const drawn = await plan(
      [layer],
      versions([], { layers: { 'pixel-layer': DRAWN } }),
    )

    expect(drawn.steps).toEqual([
      {
        stepId: layer.id,
        step: {
          kind: 'layer',
          path: IMAGE.path,
          ...DEFAULT_LAYER_SETTINGS,
          x: 100,
          y: -40,
        },
        version: DRAWN,
      },
    ])
  })

  describe('a painted layer (decisions 24 and 25)', () => {
    const CLIP: [
      [number, number],
      [number, number],
      [number, number],
      [number, number],
    ] = [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ]
    const strokes = [
      {
        stroke: {
          id: '00000000-0000-4000-8000-000000000001',
          tool: 'paint' as const,
          colour: '#ff0000',
          brush: {
            size: 4,
            hardness: 100,
            opacity: 100,
            flow: 100,
            spacing: 10,
          },
          points: [[1, 1, 1] as [number, number, number]],
          clip: CLIP,
        },
        digest: 'd'.repeat(64),
      },
      {
        stroke: {
          id: '00000000-0000-4000-8000-000000000002',
          tool: 'smudge' as const,
          strength: 50,
          brush: { size: 4, hardness: 100, spacing: 10 },
          points: [[1, 1, 1] as [number, number, number]],
          clip: CLIP,
        },
        digest: 'e'.repeat(64),
      },
    ]
    const layer = {
      ...createPixelLayerStep('image'),
      painting: { head: 'head', count: 2 },
    }
    const PAINT: StrokeVersion = { ...PAINT_VERSION }
    const SMUDGE: StrokeVersion = { ...SMUDGE_VERSION }

    it('is drawn in the browser when the browser draws every tool of its painting, each stroke by its tool’s version', async () => {
      const drawn = await plan(
        [layer],
        versions([], {
          layers: { 'pixel-layer': DRAWN },
          strokes: { paint: PAINT, smudge: SMUDGE },
        }),
        { ...lookups(), painting: async () => strokes },
      )

      expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
      expect(drawn.steps).toEqual([
        {
          stepId: layer.id,
          step: expect.objectContaining({ kind: 'layer', painting: strokes }),
          version: DRAWN,
          strokes: [PAINT, SMUDGE],
        },
      ])
    })

    it('is left to the server when one of its tools has no browser version, so a tool moves to the server by its entry alone', async () => {
      const drawn = await plan(
        [layer],
        versions([], {
          layers: { 'pixel-layer': DRAWN },
          strokes: { paint: PAINT },
        }),
        { ...lookups(), painting: async () => strokes },
      )

      expect(drawn.start).toMatchObject({
        kind: BrowserStartKind.Server,
        throughStepId: layer.id,
      })
    })

    it('draws every tool on the GPU today', () => {
      expect(BROWSER_VERSIONS.strokes).toEqual({
        paint: PAINT_VERSION,
        eraser: ERASER_VERSION,
        smudge: SMUDGE_VERSION,
        clone: CLONE_VERSION,
        heal: HEAL_VERSION,
        fill: AREA_VERSION,
        gradient: AREA_VERSION,
        bucket: AREA_VERSION,
        clear: CLEAR_VERSION,
      })
    })
  })

  it('draws a picture of its own only when the browser can draw it and every step in it', async () => {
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
          steps: [blur],
        },
        inner: [{ stepId: blur.id, step: blur, version: DRAWN }],
      },
    ])
    expect(without.start).toMatchObject({
      kind: BrowserStartKind.Server,
      throughStepId: embedded.id,
    })
  })

  it('draws a LUT step in the browser, from the LUT the server sends (LUT decision 6)', async () => {
    const step = createLutStep('grade')
    const found: PlanLookups = {
      ...lookups(),
      lut: async () => ({
        contentHash: 'a'.repeat(64),
        path: '/api/v1/luts/grade/file',
      }),
    }

    const drawn = await plan([step], BROWSER_VERSIONS, found)

    expect(drawn.start).toMatchObject({ kind: BrowserStartKind.Canvas })
    expect(drawn.steps).toMatchObject([
      {
        stepId: step.id,
        step: { kind: 'lut', lut: '/api/v1/luts/grade/file', input: 'srgb' },
        version: LUT_VERSION,
      },
    ])
  })

  it('reports the steps left out, as the server does', async () => {
    const extract = createSharpStep('extract')
    const drawn = await plan([extract], NO_BROWSER_VERSIONS)
    expect(drawn.skipped.map(({ stepId }) => stepId)).toEqual([extract.id])
  })
})
