import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import {
  createAiStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import type { PortraitFocusStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'
import { planSteps } from '@/features/pipeline/pipeline'
import {
  DEPTH_NOT_WORKED_OUT,
  createPortraitFocusStep,
} from '@/features/portrait-focus/portrait-focus'

const CANVAS = canvasOfSize(10, 10)
const BASE_KEY = canvasIdentity(CANVAS)
const DEPTH = {
  contentHash: 'd'.repeat(64),
  path: '/sources/depth.png',
  width: 10,
  height: 10,
}
const SETTINGS = { focus: 0.8, strength: 40, depthOfField: 0.2 }

function lookups(results: Record<string, string> = {}): PlanLookups {
  return {
    aiResultPath: async (key) => results[key],
    source: async (id) => (id === 'depth' ? DEPTH : undefined),
    used: async () => undefined,
    painting: async () => undefined,
  }
}

function withDepth(from: string): PortraitFocusStep {
  return {
    ...createPortraitFocusStep(SETTINGS),
    depth: { sourceId: 'depth', from },
  }
}

describe('planning a Portrait focus step (AI tools decisions 25, 26 and 30)', () => {
  it('blurs by its saved depth like a filter, never waiting for a model', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const before = await renderKey(BASE_KEY, [blur])
    const focus = withDepth(before)

    const plan = await planPipeline(CANVAS, [blur, focus], lookups())

    expect(plan.pending).toEqual([])
    expect(plan.steps).toEqual([
      blur,
      { kind: 'depth-blur', depth: DEPTH.path, settings: SETTINGS },
    ])
    expect(plan.stepIds).toEqual([blur.id, focus.id])
    expect(plan.depthSteps).toEqual([
      { stepId: focus.id, key: before, outOfDate: false },
    ])
  })

  it('keys the step by its settings and its depth by content, never by the library id', async () => {
    const focus = withDepth(BASE_KEY)
    const plan = await planPipeline(CANVAS, [focus], lookups())
    expect(await planKey(plan)).toBe(
      await renderKey(BASE_KEY, [
        {
          kind: 'portrait-focus',
          settings: SETTINGS,
          depth: DEPTH.contentHash,
        },
      ]),
    )
    const stronger = await planPipeline(
      CANVAS,
      [{ ...focus, settings: { ...SETTINGS, strength: 80 } }],
      lookups(),
    )
    expect(await planKey(stronger)).not.toBe(await planKey(plan))
  })

  it('says the depth is out of date when the picture before it changed, and keeps blurring with it', async () => {
    const focus = withDepth(await renderKey(BASE_KEY, []))
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [flip, focus], lookups())

    expect(plan.depthSteps).toEqual([
      {
        stepId: focus.id,
        key: await renderKey(BASE_KEY, [flip]),
        outOfDate: true,
      },
    ])
    expect(plan.steps.at(-1)).toMatchObject({ kind: 'depth-blur' })
  })

  it('passes the picture through until its depth is worked out, and says so', async () => {
    const flip = createSharpStep('flip')
    const focus = createPortraitFocusStep(SETTINGS)

    const plan = await planPipeline(CANVAS, [flip, focus], lookups())

    expect(plan.steps).toEqual([flip])
    expect(plan.depthSteps).toEqual([
      {
        stepId: focus.id,
        key: await renderKey(BASE_KEY, [flip]),
        outOfDate: false,
      },
    ])
    expect(plan.skipped).toEqual([
      { stepId: focus.id, message: DEPTH_NOT_WORKED_OUT },
    ])
  })

  it('leaves the step out when its depth image is gone', async () => {
    const focus = {
      ...createPortraitFocusStep(SETTINGS),
      depth: { sourceId: 'gone', from: BASE_KEY },
    }
    const plan = await planPipeline(CANVAS, [focus], lookups())
    expect(plan.steps).toEqual([])
    expect(plan.skipped).toEqual([
      { stepId: focus.id, message: 'This image is no longer available.' },
    ])
  })

  it('keys the picture before a step inside a group by everything ahead of it', async () => {
    const flip = createSharpStep('flip')
    const flop = createSharpStep('flop')
    const focus = withDepth(await renderKey(BASE_KEY, [flip, flop]))
    const group = createGroupStep([flop, focus])

    const plan = await planPipeline(
      CANVAS,
      planSteps({ steps: [flip, group] }),
      lookups(),
    )

    expect(plan.depthSteps).toEqual([
      {
        stepId: focus.id,
        key: await renderKey(BASE_KEY, [flip, flop]),
        outOfDate: false,
      },
    ])
  })

  it('keys the picture before it by the AI results ahead of it, whether or not they have run', async () => {
    const upscale = createAiStep({
      tool: AiToolId.Upscale,
      settings: { model: 'm', scale: 4, iterations: 1, tta: false },
    })
    const before = await renderKey(BASE_KEY, [upscale])
    const focus = withDepth(before)

    const plan = await planPipeline(CANVAS, [upscale, focus], lookups())

    expect(plan.depthSteps).toEqual([
      { stepId: focus.id, key: before, outOfDate: false },
    ])
  })
})
