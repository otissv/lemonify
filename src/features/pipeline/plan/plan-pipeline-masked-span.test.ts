import { describe, expect, it } from 'vitest'
import { aiWorkOf } from '@/features/ai/ai-tools'

import { aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'
import type { StepMask } from '@/features/masks/mask'
import { canvasIdentity, canvasOfSize } from '@/features/pipeline/canvas'
import {
  PipelineStepKind,
  createGroupStep,
  createSharpStep,
  planSteps,
} from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { renderKey } from '@/features/pipeline/plan/render-key'
import type { AiStep } from '@/features/pipeline/pipeline'

const CANVAS = canvasOfSize(20, 10)
const BASE_KEY = canvasIdentity(CANVAS)
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const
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
const ENGINE_MASK = {
  mask: { density: 100, steps: LEFT.steps },
  canvas: { width: 20, height: 10 },
  images: {},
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

describe('a group with a mask (masks decision 7)', () => {
  it('mixes the picture its steps make with the picture before it, by its mask', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const flip = createSharpStep('flip')
    const group = { ...createGroupStep([blur, flip]), mask: LEFT }

    const plan = await planPipeline(
      CANVAS,
      planSteps({ steps: [group] }),
      lookups(),
    )

    expect(plan.steps).toEqual([
      {
        kind: 'masked',
        mask: ENGINE_MASK,
        steps: [blur, flip],
        stepIds: [blur.id, flip.id],
      },
    ])
    expect(plan.stepIds).toEqual([group.id])
  })

  it('is opened as if it were not there when its mask is off, giving the same picture and key as no mask', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const plain = createGroupStep([blur])
    const off = { ...plain, mask: { ...LEFT, enabled: false } }

    const without = await planPipeline(
      CANVAS,
      planSteps({ steps: [plain] }),
      lookups(),
    )
    const masked = await planPipeline(
      CANVAS,
      planSteps({ steps: [off] }),
      lookups(),
    )

    expect(masked.steps).toEqual([blur])
    expect(await planKey(masked)).toBe(await planKey(without))
  })

  it('keys its picture by its mask and the steps in it', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const key = async (mask: StepMask | undefined): Promise<string> =>
      planKey(
        await planPipeline(
          CANVAS,
          planSteps({
            steps: [
              {
                ...createGroupStep([blur]),
                ...(mask === undefined ? {} : { mask }),
              },
            ],
          }),
          lookups(),
        ),
      )

    expect(await key(LEFT)).not.toBe(await key(undefined))
    expect(await key(LEFT)).not.toBe(await key({ ...LEFT, density: 40 }))
  })

  it('holds a step with a mask of its own inside it, mask in mask', async () => {
    const blur = { ...createSharpStep('blur', { sigma: 2 }), mask: LEFT }
    const group = { ...createGroupStep([blur]), mask: LEFT }

    const plan = await planPipeline(
      CANVAS,
      planSteps({ steps: [group] }),
      lookups(),
    )

    expect(plan.steps).toEqual([
      expect.objectContaining({
        kind: 'masked',
        steps: [
          expect.objectContaining({
            kind: 'masked',
            steps: [expect.objectContaining({ op: 'blur' })],
          }),
        ],
      }),
    ])
  })

  it('runs an AI step in it on the picture so far, and uses its result inside the group without dropping the picture before it', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const ai = upscaleStep()
    const group = { ...createGroupStep([ai]), mask: LEFT }
    const key = await renderKey(BASE_KEY, [blur, ai])

    const waiting = await planPipeline(
      CANVAS,
      planSteps({ steps: [blur, group] }),
      lookups(),
    )
    const done = await planPipeline(
      CANVAS,
      planSteps({ steps: [blur, group] }),
      lookups({ [key]: '/r/up.png' }),
    )

    expect(waiting.pending).toEqual([{ step: ai, work: aiWorkOf(ai), key }])
    expect(done.base).toEqual({ kind: 'canvas', canvas: CANVAS })
    expect(done.steps).toEqual([
      blur,
      {
        kind: 'masked',
        mask: ENGINE_MASK,
        steps: [{ kind: 'replace', path: '/r/up.png' }],
        stepIds: [ai.id],
      },
    ])
  })
})

describe('an AI step with a mask (masks decision 7)', () => {
  it('runs on the whole picture, under the same key as without a mask, so a result is shared', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const ai = { ...upscaleStep(), mask: LEFT }

    const plan = await planPipeline(CANVAS, [blur, ai], lookups())

    expect(plan.pending).toEqual([
      {
        step: ai,
        work: aiWorkOf(ai),
        key: await renderKey(BASE_KEY, [blur, createAiStepLike(ai)]),
      },
    ])
  })

  it('shows its result only where its mask shows, over the picture before it', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const ai = { ...upscaleStep(), mask: LEFT }
    const flip = createSharpStep('flip')
    const key =
      (await planPipeline(CANVAS, [blur, ai], lookups())).pending[0]?.key ?? ''

    const plan = await planPipeline(
      CANVAS,
      [blur, ai, flip],
      lookups({ [key]: '/r/up.png' }),
    )

    expect(plan.base).toEqual({ kind: 'canvas', canvas: CANVAS })
    expect(plan.steps).toEqual([
      blur,
      {
        kind: 'masked',
        mask: ENGINE_MASK,
        steps: [{ kind: 'replace', path: '/r/up.png' }],
        stepIds: [ai.id],
      },
      flip,
    ])
    expect(plan.stepIds).toEqual([blur.id, ai.id, flip.id])
  })

  it('limits Denoise to where its mask shows, as any AI step (AI tools decision 36)', async () => {
    const ai = {
      id: crypto.randomUUID(),
      kind: PipelineStepKind.Ai,
      enabled: true,
      tool: AiToolId.Denoise,
      settings: { model: 'scunet-real-psnr' },
      mask: LEFT,
    } as const
    const key =
      (await planPipeline(CANVAS, [ai], lookups())).pending[0]?.key ?? ''

    const plan = await planPipeline(
      CANVAS,
      [ai],
      lookups({ [key]: '/r/denoised.png' }),
    )

    expect(plan.steps).toEqual([
      {
        kind: 'masked',
        mask: ENGINE_MASK,
        steps: [{ kind: 'replace', path: '/r/denoised.png' }],
        stepIds: [ai.id],
      },
    ])
  })

  it('masks its stand-in too, and keys the picture by its mask', async () => {
    const ai = { ...upscaleStep(), mask: LEFT }

    const plan = await planPipeline(CANVAS, [ai], lookups(), {
      standIn: aiStandIn,
    })
    const plain = await planPipeline(
      CANVAS,
      [{ ...ai, mask: { ...LEFT, enabled: false } }],
      lookups(),
      { standIn: aiStandIn },
    )

    expect(plan.steps).toEqual([
      {
        kind: 'masked',
        mask: ENGINE_MASK,
        steps: [{ kind: 'scale', factor: 4 }],
        stepIds: [ai.id],
      },
    ])
    expect(plain.steps).toEqual([{ kind: 'scale', factor: 4 }])
    expect(await planKey(plan)).not.toBe(await planKey(plain))
  })
})

/** The AI step as the key of its result sees it: its mask plays no part. */
/** An Upscale step, typed as one, so its settings stay Upscale's when it is spread. */
function upscaleStep(): Extract<AiStep, { tool: AiToolId.Upscale }> {
  return {
    id: crypto.randomUUID(),
    kind: PipelineStepKind.Ai,
    enabled: true,
    ...UPSCALE,
  }
}

function createAiStepLike<Step extends { mask?: unknown }>(
  step: Step,
): Omit<Step, 'mask'> {
  const { mask: _mask, ...rest } = step
  return rest
}
