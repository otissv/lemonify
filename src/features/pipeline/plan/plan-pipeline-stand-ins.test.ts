import { describe, expect, it } from 'vitest'
import { aiWorkOf } from '@/features/ai/ai-tools'

import { AiStandInKind, aiStandIn } from '@/features/ai/ai-stand-ins'
import type { AiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import {
  createAiStep,
  createEmbeddedDocumentStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'

const CANVAS = canvasOfSize(10, 10)
const BASE_KEY = canvasIdentity(CANVAS)
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const
const PASS_THROUGH = (): AiStandIn => ({ kind: AiStandInKind.PassThrough })

function lookups(results: Record<string, string> = {}): PlanLookups {
  return {
    aiResultPath: async (key) => results[key],
    source: async () => undefined,
    used: async () => undefined,
    painting: async () => undefined,
    lut: async () => undefined,
    depth: async () => undefined,
  }
}

describe('planning with stand-ins for AI steps that have not run (decisions 6 to 8)', () => {
  it('holds everything after the AI step when no stand-ins are asked for, as an export or an AI run needs', async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const plan = await planPipeline(CANVAS, [ai, flip], lookups())
    expect(plan.steps).toEqual([])
    expect(plan.pending.map(({ step }) => step.id)).toEqual([ai.id])
  })

  it('stands in for upscale with a resize to the upscaled size, and renders the steps after it', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [blur, ai, flip], lookups(), {
      standIn: aiStandIn,
    })

    expect(plan.base).toEqual({ kind: 'canvas', canvas: CANVAS })
    expect(plan.steps).toEqual([blur, { kind: 'scale', factor: 4 }, flip])
    expect(plan.stepIds).toEqual([blur.id, ai.id, flip.id])
    expect(plan.pending).toEqual([
      {
        step: ai,
        work: aiWorkOf(ai),
        key: await renderKey(BASE_KEY, [blur, ai]),
      },
    ])
    expect(plan.standIns).toEqual([ai.id])
    expect(await planKey(plan)).toBe(
      await renderKey(BASE_KEY, [blur, { kind: 'scale', factor: 4 }, flip]),
    )
  })

  it('passes the picture through unchanged for a tool with no stand-in', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [blur, ai, flip], lookups(), {
      standIn: PASS_THROUGH,
    })

    expect(plan.steps).toEqual([blur, flip])
    expect(plan.standIns).toEqual([ai.id])
    expect(await planKey(plan)).toBe(await renderKey(BASE_KEY, [blur, flip]))
  })

  it('uses the result once there is one, as without stand-ins', async () => {
    const ai = createAiStep(UPSCALE)
    const flip = createSharpStep('flip')
    const key = await renderKey(BASE_KEY, [ai])

    const plan = await planPipeline(
      CANVAS,
      [ai, flip],
      lookups({ [key]: '/results/upscaled' }),
      { standIn: aiStandIn },
    )

    expect(plan.base).toEqual({ kind: 'file', path: '/results/upscaled' })
    expect(plan.steps).toEqual([flip])
    expect(plan.pending).toEqual([])
    expect(plan.standIns).toEqual([])
  })

  it('stands in for each AI step that waits, keeping each one’s own key', async () => {
    const first = createAiStep(UPSCALE)
    const second = createAiStep({
      ...UPSCALE,
      settings: { ...UPSCALE.settings, scale: 2 },
    })

    const plan = await planPipeline(CANVAS, [first, second], lookups(), {
      standIn: aiStandIn,
    })

    expect(plan.steps).toEqual([
      { kind: 'scale', factor: 4 },
      { kind: 'scale', factor: 2 },
    ])
    expect(plan.pending.map(({ key }) => key)).toEqual([
      await renderKey(BASE_KEY, [first]),
      await renderKey(BASE_KEY, [first, second]),
    ])
  })

  it('stands in inside an embedded document layer too', async () => {
    const ai = createAiStep(UPSCALE)
    const embedded = createEmbeddedDocumentStep([ai])

    const plan = await planPipeline(CANVAS, [embedded], lookups(), {
      standIn: aiStandIn,
    })

    expect(plan.steps).toMatchObject([
      { kind: 'embedded-document', steps: [{ kind: 'scale', factor: 4 }] },
    ])
    expect(plan.pending.map(({ step }) => step.id)).toEqual([ai.id])
    expect(plan.subPlans.get(embedded.id)?.standIns).toEqual([ai.id])
  })
})
