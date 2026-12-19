import { describe, expect, it } from 'vitest'

import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import type { StepMask } from '@/features/masks/mask'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'
import {
  SUBJECT_POSITION,
  subjectModel,
} from '@/features/smart-crop/subject-resize'

const CANVAS = canvasOfSize(40, 20)
const BASE_KEY = canvasIdentity(CANVAS)
const MODEL = subjectModel()
const WORK = { tool: AiToolId.Saliency, settings: { model: MODEL } }
const MATTE = { kind: 'subject-matte', model: MODEL } as const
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

function subjectResize(width = 10, height = 20) {
  return createSharpStep('resize', {
    width,
    height,
    position: SUBJECT_POSITION,
  })
}

describe('planning a Subject (AI) resize (AI tools decisions 56 and 59)', () => {
  it("waits for U²-Net's matte of the picture before it, as an AI step waits for its result", async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const resize = subjectResize()
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [blur, resize, flip], lookups())

    expect(plan.steps).toEqual([blur])
    expect(plan.pending).toEqual([
      {
        step: resize,
        work: WORK,
        key: await renderKey(BASE_KEY, [blur, MATTE]),
      },
    ])
  })

  it('crops to the subject with the kept matte once there is one, and lists it with the AI work the picture needs', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const resize = subjectResize()
    const flip = createSharpStep('flip')
    const key = await renderKey(BASE_KEY, [blur, MATTE])

    const plan = await planPipeline(
      CANVAS,
      [blur, resize, flip],
      lookups({ [key]: '/results/matte' }),
    )

    expect(plan.pending).toEqual([])
    expect(plan.steps).toEqual([
      blur,
      {
        kind: 'subject-resize',
        options: { width: 10, height: 20 },
        matte: '/results/matte',
      },
      flip,
    ])
    expect(plan.stepIds).toEqual([blur.id, resize.id, flip.id])
    expect(plan.aiSteps).toEqual([{ stepId: resize.id, key }])
  })

  it('keeps the same matte when the width, height or fit changes, so it is not worked out again', async () => {
    const results = lookups({ [await renderKey(BASE_KEY, [MATTE])]: '/m' })
    const small = await planPipeline(CANVAS, [subjectResize(10, 20)], results)
    const large = await planPipeline(CANVAS, [subjectResize(300, 100)], results)
    expect(small.pending).toEqual([])
    expect(large.pending).toEqual([])
  })

  it('needs a new matte when the picture before it changes', async () => {
    const resize = subjectResize()
    const results = lookups({ [await renderKey(BASE_KEY, [MATTE])]: '/m' })
    const plan = await planPipeline(
      CANVAS,
      [createSharpStep('flip'), resize],
      results,
    )
    expect(plan.pending.map(({ step }) => step.id)).toEqual([resize.id])
  })

  it('gives the picture a key of its own, apart from a plain resize of the same size', async () => {
    const results = lookups({ [await renderKey(BASE_KEY, [MATTE])]: '/m' })
    const subject = await planPipeline(CANVAS, [subjectResize()], results)
    const plain = await planPipeline(
      CANVAS,
      [createSharpStep('resize', { width: 10, height: 20 })],
      results,
    )
    expect(await planKey(subject)).not.toBe(await planKey(plain))
  })

  it('stands in with a plain cover resize of the same size until the matte is worked out', async () => {
    const resize = subjectResize()
    const flip = createSharpStep('flip')

    const plan = await planPipeline(CANVAS, [resize, flip], lookups(), {
      standIn: aiStandIn,
    })

    expect(plan.steps).toEqual([
      { ...resize, options: { width: 10, height: 20 } },
      flip,
    ])
    expect(plan.stepIds).toEqual([resize.id, flip.id])
    expect(plan.standIns).toEqual([resize.id])
    expect(plan.pending.map(({ step }) => step.id)).toEqual([resize.id])
  })

  it('is left out with the reason when it is not set up to crop', async () => {
    const resize = createSharpStep('resize', {
      width: 10,
      height: 20,
      fit: 'contain',
      position: SUBJECT_POSITION,
    })

    const plan = await planPipeline(CANVAS, [resize], lookups())

    expect(plan.pending).toEqual([])
    expect(plan.skipped.map(({ stepId }) => stepId)).toEqual([resize.id])
  })

  it('crops only where its own mask shows', async () => {
    const resize = { ...subjectResize(), mask: LEFT }
    const key = await renderKey(BASE_KEY, [MATTE])

    const plan = await planPipeline(CANVAS, [resize], lookups({ [key]: '/m' }))

    const [step] = plan.steps
    expect(step?.kind).toBe('masked')
    if (step?.kind !== 'masked') return
    expect(step.steps).toEqual([
      {
        kind: 'subject-resize',
        options: { width: 10, height: 20 },
        matte: '/m',
      },
    ])
  })
})
