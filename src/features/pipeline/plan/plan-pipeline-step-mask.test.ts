import { describe, expect, it } from 'vitest'

import type { StepMask } from '@/features/masks/mask'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  DEFAULT_LAYER_SETTINGS,
  layerSettingsOf,
} from '@/features/pipeline/layer'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'

const CANVAS = canvasOfSize(20, 10)
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const FILE = {
  contentHash: 'a'.repeat(64),
  path: '/data/a',
  width: 4,
  height: 4,
}

const lookups: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async (id) => (id === SOURCE ? FILE : undefined),
  used: async () => undefined,
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}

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
const WITH_IMAGE: StepMask = {
  ...LEFT,
  steps: [
    {
      op: 'image',
      mode: 'add',
      strength: 100,
      image: {
        sourceId: SOURCE,
        channel: 'alpha',
        fit: 'inside',
        anchor: 'centre',
        x: 0,
        y: 0,
        scale: 100,
        rotation: 0,
      },
    },
  ],
}

describe("planning a step's mask (masks decisions 3, 5 and 7)", () => {
  it('mixes an effect step with the picture before it by its mask, which lies over the canvas', async () => {
    const blur = { ...createSharpStep('blur', { sigma: 2 }), mask: LEFT }
    const plan = await planPipeline(CANVAS, [blur], lookups)

    expect(plan.steps).toEqual([
      {
        kind: 'masked',
        mask: {
          mask: { density: 100, steps: LEFT.steps },
          canvas: { width: 20, height: 10 },
          images: {},
        },
        steps: [expect.objectContaining({ kind: 'sharp', op: 'blur' })],
        stepIds: [blur.id],
      },
    ])
  })

  it("follows a layer's placement unless pinned, for a pixel layer and an embedded document layer alike", async () => {
    const layer = { ...createPixelLayerStep(SOURCE), x: 3, mask: LEFT }
    const pinned = { ...layer, mask: { ...LEFT, pinned: true } }
    const embedded = {
      ...createEmbeddedDocumentStep([]),
      scale: 50,
      mask: LEFT,
    }

    const [moving] = (await planPipeline(CANVAS, [layer], lookups)).steps
    const [still] = (await planPipeline(CANVAS, [pinned], lookups)).steps
    const [picture] = (await planPipeline(CANVAS, [embedded], lookups)).steps

    expect(moving).toMatchObject({
      kind: 'masked',
      mask: { placement: layerSettingsOf(layer) },
    })
    expect(still).toMatchObject({ kind: 'masked' })
    expect(still).not.toHaveProperty('mask.placement')
    expect(picture).toMatchObject({
      kind: 'masked',
      mask: { placement: { ...DEFAULT_LAYER_SETTINGS, scale: 50 } },
    })
  })

  it('resolves the library images its mask uses, and leaves the step out when one is gone', async () => {
    const blur = { ...createSharpStep('blur', { sigma: 2 }), mask: WITH_IMAGE }
    const gone = {
      ...blur,
      id: crypto.randomUUID(),
      mask: {
        ...WITH_IMAGE,
        steps: [
          {
            ...WITH_IMAGE.steps[0],
            image: {
              ...(WITH_IMAGE.steps[0] as { image: object }).image,
              sourceId: '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a99',
            },
          },
        ],
      } as StepMask,
    }

    const found = await planPipeline(CANVAS, [blur], lookups)
    const missing = await planPipeline(CANVAS, [gone], lookups)

    expect(found.steps[0]).toMatchObject({
      mask: { images: { [SOURCE]: FILE.path } },
    })
    expect(missing.steps).toEqual([])
    expect(missing.skipped).toEqual([
      { stepId: gone.id, message: 'This image is no longer available.' },
    ])
  })

  it('applies the step whole when its mask is switched off, as if it had none', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const off = { ...blur, mask: { ...LEFT, enabled: false } }

    const plain = await planPipeline(CANVAS, [blur], lookups)
    const masked = await planPipeline(CANVAS, [off], lookups)

    expect(masked.steps).toEqual(plain.steps)
    expect(await planKey(masked)).toBe(await planKey(plain))
  })

  it("keys a layer by its mask's content alone, so a switched-off mask on a layer changes nothing", async () => {
    const layer = createPixelLayerStep(SOURCE)
    const off = { ...layer, mask: { ...WITH_IMAGE, enabled: false } }

    const plain = await planPipeline(CANVAS, [layer], lookups)
    const masked = await planPipeline(CANVAS, [off], lookups)

    expect(await planKey(masked)).toBe(await planKey(plain))
  })

  it('keys the picture by the mask, so a changed mask is a new picture', async () => {
    const blur = createSharpStep('blur', { sigma: 2 })
    const key = async (mask: StepMask): Promise<string> =>
      planKey(await planPipeline(CANVAS, [{ ...blur, mask }], lookups))

    expect(await key(LEFT)).not.toBe(await key({ ...LEFT, density: 50 }))
    expect(await key(LEFT)).not.toBe(
      await planKey(await planPipeline(CANVAS, [blur], lookups)),
    )
  })
})
