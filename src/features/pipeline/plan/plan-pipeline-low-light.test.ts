import { describe, expect, it } from 'vitest'

import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import type { StepMask } from '@/features/masks/mask'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import { createAiStep, createSharpStep } from '@/features/pipeline/pipeline'
import type { AiStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import { renderKey } from '@/features/pipeline/plan/render-key'

const CANVAS = canvasOfSize(40, 20)
const BASE_KEY = canvasIdentity(CANVAS)
const RESULT = '/results/bright'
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

function lowLight(strength: number, model = 'cidnet-generalization'): AiStep {
  return createAiStep({
    tool: AiToolId.LowLight,
    settings: { model, strength },
  })
}

/** The key Low-light enhance's result is kept under: the step at full Strength, so every Strength shares it. */
async function resultKey(
  before: ReadonlyArray<Parameters<typeof renderKey>[1][number]>,
  step: AiStep,
): Promise<string> {
  if (step.tool !== AiToolId.LowLight) throw new Error('Not Low-light enhance.')
  return renderKey(BASE_KEY, [
    ...before,
    { ...step, settings: { ...step.settings, strength: 100 } },
  ])
}

/** The kept result shown evenly over the picture before it, as much as Strength says. */
function mixed(stepId: string, strength: number): PlanEngineStep {
  return {
    kind: 'masked',
    mask: {
      mask: { density: 100 - strength, steps: [] },
      canvas: { width: CANVAS.width, height: CANVAS.height },
      images: {},
    },
    steps: [{ kind: 'replace', path: RESULT }],
    stepIds: [stepId],
  }
}

describe('planning Low-light enhance (AI tools decisions 73 and 75)', () => {
  it('waits for the model, keyed by the picture before it and the model, not by Strength', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const step = lowLight(40)

    const plan = await planPipeline(CANVAS, [blur, step], lookups())

    expect(plan.steps).toEqual([blur])
    expect(plan.pending).toEqual([
      {
        step,
        work: { tool: AiToolId.LowLight, settings: step.settings },
        key: await resultKey([blur], step),
      },
    ])
  })

  it('needs a new run when the model changes', async () => {
    expect(await resultKey([], lowLight(100, 'other'))).not.toBe(
      await resultKey([], lowLight(100)),
    )
  })

  it('draws the kept result as it is at full Strength', async () => {
    const step = lowLight(100)
    const flip = createSharpStep('flip')
    const key = await resultKey([], step)

    const plan = await planPipeline(
      CANVAS,
      [step, flip],
      lookups({ [key]: RESULT }),
    )

    expect(plan.base).toEqual({ kind: 'file', path: RESULT })
    expect(plan.steps).toEqual([flip])
    expect(plan.pending).toEqual([])
  })

  it('below full Strength, shows the kept result evenly over the picture before it, keeping that picture', async () => {
    const before = createSharpStep('blur', { sigma: 2 })
    const step = lowLight(40)
    const flip = createSharpStep('flip')
    const key = await resultKey([before], step)

    const plan = await planPipeline(
      CANVAS,
      [before, step, flip],
      lookups({ [key]: RESULT }),
    )

    expect(plan.base).toEqual({ kind: 'canvas', canvas: CANVAS })
    expect(plan.steps).toEqual([before, mixed(step.id, 40), flip])
    expect(plan.stepIds).toEqual([before.id, step.id, flip.id])
  })

  it('keeps the same result when Strength changes, so the model does not run again', async () => {
    const results = lookups({
      [await resultKey([], lowLight(100))]: RESULT,
    })
    for (const strength of [0, 25, 70, 100]) {
      const plan = await planPipeline(CANVAS, [lowLight(strength)], results)
      expect(plan.pending).toEqual([])
    }
  })

  it('gives each Strength a picture key of its own, and keys the AI work after it by it', async () => {
    const results = lookups({
      [await resultKey([], lowLight(100))]: RESULT,
    })
    const after = createAiStep({
      tool: AiToolId.Denoise,
      settings: { model: 'scunet-real-psnr' },
    })
    const half = await planPipeline(CANVAS, [lowLight(50), after], results)
    const full = await planPipeline(CANVAS, [lowLight(100), after], results)
    expect(await planKey(half)).not.toBe(await planKey(full))
    expect(half.pending[0]?.key).not.toBe(full.pending[0]?.key)
  })

  it('passes the picture on unchanged as its stand-in until the model has run', async () => {
    const step = lowLight(40)
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [step, flip], lookups(), {
      standIn: aiStandIn,
    })

    expect(plan.steps).toEqual([flip])
    expect(plan.standIns).toEqual([step.id])
  })

  it('shows the result at its Strength only where its own mask does', async () => {
    const step = { ...lowLight(40), mask: LEFT }
    const key = await resultKey([], lowLight(40))

    const plan = await planPipeline(CANVAS, [step], lookups({ [key]: RESULT }))

    const [masked] = plan.steps
    expect(masked?.kind).toBe('masked')
    if (masked?.kind !== 'masked') return
    expect(masked.steps).toEqual([mixed(step.id, 40)])
    expect(masked.stepIds).toEqual([step.id])
  })

  it('shows the result through its own mask alone at full Strength', async () => {
    const step = { ...lowLight(100), mask: LEFT }
    const key = await resultKey([], lowLight(100))

    const plan = await planPipeline(CANVAS, [step], lookups({ [key]: RESULT }))

    const [masked] = plan.steps
    if (masked?.kind !== 'masked') throw new Error('Not masked.')
    expect(masked.steps).toEqual([{ kind: 'replace', path: RESULT }])
  })
})
