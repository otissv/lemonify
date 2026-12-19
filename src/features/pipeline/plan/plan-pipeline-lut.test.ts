import { describe, expect, it } from 'vitest'

import {
  LUT_GONE,
  NO_LUT_CHOSEN,
  createLutStep,
} from '@/features/luts/lut-step'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'

const CANVAS = canvasOfSize(10, 10)
const BASE_KEY = canvasIdentity(CANVAS)
const HASH = 'a'.repeat(64)

const LOOKUPS: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async () => undefined,
  used: async () => undefined,
  painting: async () => undefined,
  depth: async () => undefined,
  lut: async (id) =>
    id === 'film' || id === 'copy'
      ? { path: '/luts/film', contentHash: HASH }
      : undefined,
}

describe('planning a LUT step', () => {
  it('looks the picture up after the steps before it', async () => {
    const flip = createSharpStep('flip')
    const blend = { mode: 'multiply', opacity: 40 } as const
    const step = { ...createLutStep('film'), blend }

    const plan = await planPipeline(CANVAS, [flip, step], LOOKUPS)

    expect(plan.steps).toEqual([
      flip,
      { kind: 'lut', lut: '/luts/film', input: 'srgb', blend },
    ])
    expect(plan.stepIds).toEqual([flip.id, step.id])
    expect(plan.skipped).toEqual([])
  })

  it('keys the step by the content of its LUT, its input and its blend', async () => {
    const step = createLutStep('film')
    const key = await planKey(await planPipeline(CANVAS, [step], LOOKUPS))

    expect(key).toBe(
      await renderKey(BASE_KEY, [
        { kind: 'lut', lut: HASH, input: 'srgb', blend: undefined },
      ]),
    )
    const same = await planPipeline(CANVAS, [createLutStep('copy')], LOOKUPS)
    expect(await planKey(same)).toBe(key)
    const linear = await planPipeline(
      CANVAS,
      [{ ...step, input: 'linear' }],
      LOOKUPS,
    )
    expect(await planKey(linear)).not.toBe(key)
  })

  it.each([
    ['no LUT is chosen', createLutStep(), NO_LUT_CHOSEN],
    ['its LUT is gone', createLutStep('deleted'), LUT_GONE],
  ])('leaves the step out when %s', async (_name, step, message) => {
    const plan = await planPipeline(CANVAS, [step], LOOKUPS)

    expect(plan.steps).toEqual([])
    expect(plan.skipped).toEqual([{ stepId: step.id, message }])
  })
})
