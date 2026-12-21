import { describe, expect, it } from 'vitest'

import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import type { StepMask } from '@/features/masks/mask'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import {
  PipelineStepKind,
  createAiStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { AiStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'

const CANVAS = canvasOfSize(40, 20)
const BASE_KEY = canvasIdentity(CANVAS)
const LEFT: StepMask = {
  density: 100,
  enabled: true,
  pinned: false,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [10, 10] },
    },
  ],
}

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

function colourise(strength: number): AiStep {
  return createAiStep({
    tool: AiToolId.Colourise,
    settings: { model: 'ddcolor-large', strength },
  })
}

/** The key Colourise's result is kept under: the step at full Strength, so every Strength shares it. */
async function resultKey(
  before: ReadonlyArray<Parameters<typeof renderKey>[1][number]>,
  step: AiStep,
): Promise<string> {
  if (step.tool !== AiToolId.Colourise) throw new Error('Not Colourise.')
  return renderKey(BASE_KEY, [
    ...before,
    { ...step, settings: { ...step.settings, strength: 100 } },
  ])
}

function saturation(stepId: string, amount: number) {
  return {
    id: stepId,
    kind: PipelineStepKind.Sharp,
    op: 'modulate',
    options: { saturation: amount },
    enabled: true,
  }
}

describe('planning Colourise (AI tools decisions 62 and 64)', () => {
  it('waits for the model, keyed by the picture before it and the model, not by Strength', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const step = colourise(40)

    const plan = await planPipeline(CANVAS, [blur, step], lookups())

    expect(plan.steps).toEqual([blur])
    expect(plan.pending).toEqual([
      {
        step,
        work: { tool: AiToolId.Colourise, settings: step.settings },
        key: await resultKey([blur], step),
      },
    ])
  })

  it('draws the kept result as it is at full Strength', async () => {
    const step = colourise(100)
    const flip = createSharpStep('flip')
    const key = await resultKey([], step)

    const plan = await planPipeline(
      CANVAS,
      [step, flip],
      lookups({ [key]: '/results/colour' }),
    )

    expect(plan.base).toEqual({ kind: 'file', path: '/results/colour' })
    expect(plan.steps).toEqual([flip])
    expect(plan.pending).toEqual([])
  })

  it("mixes the kept result with grey by Strength, as Sharp's modulate saturation, after it", async () => {
    const step = colourise(40)
    const flip = createSharpStep('flip')
    const key = await resultKey([], step)

    const plan = await planPipeline(
      CANVAS,
      [step, flip],
      lookups({ [key]: '/results/colour' }),
    )

    expect(plan.base).toEqual({ kind: 'file', path: '/results/colour' })
    expect(plan.steps).toEqual([saturation(step.id, 0.4), flip])
    expect(plan.stepIds).toEqual([step.id, flip.id])
  })

  it('keeps the same result when Strength changes, so the model does not run again', async () => {
    const results = lookups({
      [await resultKey([], colourise(100))]: '/results/colour',
    })
    for (const strength of [0, 25, 70, 100]) {
      const plan = await planPipeline(CANVAS, [colourise(strength)], results)
      expect(plan.pending).toEqual([])
    }
  })

  it('gives each Strength a picture key of its own', async () => {
    const results = lookups({
      [await resultKey([], colourise(100))]: '/results/colour',
    })
    const half = await planPipeline(CANVAS, [colourise(50)], results)
    const full = await planPipeline(CANVAS, [colourise(100)], results)
    expect(await planKey(half)).not.toBe(await planKey(full))
  })

  it('keys the AI work after it by its Strength, since the picture it works on differs', async () => {
    const results = lookups({
      [await resultKey([], colourise(100))]: '/results/colour',
    })
    const after = createAiStep({
      tool: AiToolId.Denoise,
      settings: { model: 'scunet-real-psnr' },
    })
    const half = await planPipeline(CANVAS, [colourise(50), after], results)
    const full = await planPipeline(CANVAS, [colourise(100), after], results)
    expect(half.pending[0]?.key).not.toBe(full.pending[0]?.key)
  })

  it('passes the picture on unchanged as its stand-in until the model has run', async () => {
    const step = colourise(40)
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [step, flip], lookups(), {
      standIn: aiStandIn,
    })

    expect(plan.steps).toEqual([flip])
    expect(plan.standIns).toEqual([step.id])
    expect(plan.pending.map(({ step: waiting }) => waiting.id)).toEqual([
      step.id,
    ])
  })

  it('shows the result and its Strength only where its own mask does', async () => {
    const step = { ...colourise(40), mask: LEFT }
    const key = await resultKey([], colourise(40))

    const plan = await planPipeline(
      CANVAS,
      [step],
      lookups({ [key]: '/results/colour' }),
    )

    const [masked] = plan.steps
    expect(masked?.kind).toBe('masked')
    if (masked?.kind !== 'masked') return
    expect(masked.steps).toEqual([
      { kind: 'replace', path: '/results/colour' },
      saturation(step.id, 0.4),
    ])
    expect(masked.stepIds).toEqual([step.id, step.id])
  })
})
