import { describe, expect, it } from 'vitest'

import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createAiStep,
  createGroupStep,
  createSharpStep,
  planSteps,
} from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type {
  PipelinePlan,
  PlanLookups,
} from '@/features/pipeline/plan/plan-pipeline'
import { stepsBefore } from '@/features/pipeline/step-input'
import { omitAiSteps } from '@/features/workflows/workflow-thumb-plan'

const CANVAS = canvasOfSize(20, 10)
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

function lookups(results: Record<string, string> = {}): PlanLookups {
  return {
    aiResultPath: async (key) => results[key],
    source: async (id) => ({
      path: `/images/${id}.png`,
      contentHash: `hash-${id}`,
      width: 20,
      height: 10,
    }),
    used: async () => undefined,
    painting: async () => undefined,
    lut: async () => undefined,
    depth: async () => undefined,
  }
}

function clipped<Step extends object>(step: Step): Step & { clipped: true } {
  return { ...step, clipped: true }
}

function plan(
  steps: PipelineStep[],
  results: Record<string, string> = {},
  standIn = false,
): Promise<PipelinePlan> {
  return planPipeline(
    CANVAS,
    planSteps({ steps }),
    lookups(results),
    standIn ? { standIn: aiStandIn } : {},
  )
}

function layerWith(sourceId: string): ReturnType<typeof createPixelLayerStep> {
  return createPixelLayerStep(sourceId)
}

function engineLayerOf(step: ReturnType<typeof createPixelLayerStep>): unknown {
  return {
    kind: 'layer',
    path: `/images/${step.sourceId}.png`,
    ...layerSettingsOf(step),
  }
}

describe('clipping masks in the plan (masks decision 14)', () => {
  it('draws the base, then the clipped steps shown only where the base has pixels', async () => {
    const base = layerWith('a')
    const blur = clipped(createSharpStep('blur', { sigma: 2 }))
    const top = clipped(layerWith('b'))

    const planned = await plan([base, blur, top])

    expect(planned.steps).toEqual([
      {
        kind: 'clipped',
        base: [engineLayerOf(base)],
        baseStepIds: [base.id],
        steps: [blur, engineLayerOf(top)],
        stepIds: [blur.id, top.id],
      },
    ])
    expect(planned.stepIds).toEqual([base.id])
    expect(planned.applied.map((step) => step.id)).toEqual([
      base.id,
      blur.id,
      top.id,
    ])
  })

  it('keys a clipped picture apart from the same steps unclipped', async () => {
    const base = layerWith('a')
    const blur = createSharpStep('blur', { sigma: 2 })

    const plain = await plan([base, blur])
    const clip = await plan([base, clipped(blur)])

    expect(await planKey(clip)).not.toBe(await planKey(plain))
  })

  it('shows nothing of the clipped steps when the base draws nothing', async () => {
    const empty = createPixelLayerStep()
    const blur = clipped(createSharpStep('blur', { sigma: 2 }))

    const planned = await plan([empty, blur])

    expect(planned.steps).toEqual([])
    expect(planned.applied).toEqual([])
  })

  it('draws only the base when every clipped step is off', async () => {
    const base = layerWith('a')
    const blur = { ...clipped(createSharpStep('blur', {})), enabled: false }

    const planned = await plan([base, blur])

    expect(planned.steps).toEqual([engineLayerOf(base)])
    expect(planned.stepIds).toEqual([base.id])
  })

  it('clips to a group as a whole', async () => {
    const inside = layerWith('a')
    const flip = createSharpStep('flip')
    const group = createGroupStep([inside, flip])
    const top = clipped(layerWith('b'))

    const planned = await plan([group, top])

    expect(planned.steps).toEqual([
      {
        kind: 'clipped',
        base: [engineLayerOf(inside), flip],
        baseStepIds: [inside.id, flip.id],
        steps: [engineLayerOf(top)],
        stepIds: [top.id],
      },
    ])
    expect(planned.stepIds).toEqual([group.id])
  })

  it('keys a clipped AI step by the base under it, and replaces only inside the clip', async () => {
    const base = layerWith('a')
    const ai = clipped(createAiStep(UPSCALE))

    const waiting = await plan([base, ai])
    const key = waiting.pending[0]?.key
    if (key === undefined) throw new Error('The AI step should wait.')
    const done = await plan([base, ai], { [key]: '/results/ai.png' })

    expect(waiting.steps).toEqual([engineLayerOf(base)])
    expect(done.base).toEqual(waiting.base)
    expect(done.steps).toEqual([
      {
        kind: 'clipped',
        base: [engineLayerOf(base)],
        baseStepIds: [base.id],
        steps: [{ kind: 'replace', path: '/results/ai.png' }],
        stepIds: [ai.id],
      },
    ])
  })

  it('draws the stand-in of a clipped AI step with no result inside the clip', async () => {
    const base = layerWith('a')
    const ai = clipped(createAiStep(UPSCALE))

    const planned = await plan([base, ai], {}, true)

    expect(planned.standIns).toEqual([ai.id])
    expect(planned.steps).toEqual([
      {
        kind: 'clipped',
        base: [engineLayerOf(base)],
        baseStepIds: [base.id],
        steps: [{ kind: 'scale', factor: 4 }],
        stepIds: [ai.id],
      },
    ])
  })
})

describe('the steps around a clipped step', () => {
  it('a clipped step acts on the picture with its base drawn', () => {
    const base = layerWith('a')
    const blur = clipped(createSharpStep('blur', {}))
    const top = clipped(createSharpStep('flip'))

    expect(stepsBefore({ steps: [base, blur, top] }, top.id)).toEqual([
      base,
      blur,
    ])
    expect(stepsBefore({ steps: [base, blur, top] }, base.id)).toEqual([])
  })

  it('a workflow thumbnail leaves out the AI steps of a clip span', () => {
    const base = layerWith('a')
    const ai = clipped(createAiStep(UPSCALE))
    const blur = clipped(createSharpStep('blur', {}))

    expect(omitAiSteps(planSteps({ steps: [base, ai, blur] }))).toEqual(
      planSteps({ steps: [base, blur] }),
    )
  })
})
