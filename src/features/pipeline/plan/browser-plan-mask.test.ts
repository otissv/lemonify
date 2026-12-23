import { describe, expect, it } from 'vitest'

import type { Mask, MaskStep } from '@/features/masks/mask'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import {
  BrowserStartKind,
  browserPlan,
} from '@/features/pipeline/plan/browser-plan'
import {
  BROWSER_VERSIONS,
  NO_BROWSER_VERSIONS,
} from '@/features/pipeline/plan/browser-versions'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { MASK_LAYER_VERSION } from '@/features/render-engine/versions/layer-versions'

const CANVAS = canvasOfSize(64, 48)
const SOURCE = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/v1/preview-copies/images/image',
  width: 8,
  height: 8,
}

const lookups: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async (id) => (id === SOURCE ? IMAGE : undefined),
  used: async () => undefined,
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}

const SHAPED: Mask = {
  density: 70,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'ellipse', centre: [32, 24], radii: [20, 12] },
    },
    { op: 'feather', radius: 3 },
  ],
}
const IMAGE_STEP: Extract<MaskStep, { op: 'image' }> = {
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
}
const WITH_IMAGE: Mask = { density: 100, steps: [IMAGE_STEP] }

const PAINTING_HEAD = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a20'
const PAINTED: PaintStroke = {
  digest: 'd'.repeat(64),
  stroke: {
    tool: 'paint',
    id: PAINTING_HEAD,
    colour: '#ffffff',
    brush: { size: 8, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [4, 4, 1],
      [40, 30, 1],
    ],
    clip: [
      [0, 0],
      [64, 0],
      [64, 48],
      [0, 48],
    ],
  },
}

/** One of each kind of mask step; a new kind is a type error here until it is added. */
const EVERY_STEP: {
  readonly [Op in MaskStep['op']]: Extract<MaskStep, { op: Op }>
} = {
  shape: {
    op: 'shape',
    mode: 'add',
    strength: 100,
    shape: { kind: 'rectangle', from: [4, 4], to: [40, 30] },
  },
  invert: { op: 'invert' },
  feather: { op: 'feather', radius: 3 },
  smooth: { op: 'smooth', radius: 2 },
  contrast: { op: 'contrast', amount: 40 },
  'shift-edge': { op: 'shift-edge', by: 20 },
  grow: { op: 'grow', by: 2 },
  gradient: {
    op: 'gradient',
    mode: 'add',
    strength: 100,
    gradient: { type: 'linear', from: [0, 0], to: [64, 0] },
  },
  image: IMAGE_STEP,
  painting: { op: 'painting' },
  blur: { op: 'blur', radius: 2 },
  levels: {
    op: 'levels',
    inputBlack: 10,
    inputWhite: 240,
    gamma: 1.2,
    outputBlack: 0,
    outputWhite: 255,
  },
  curves: {
    op: 'curves',
    points: [
      [0, 0],
      [128, 160],
      [255, 255],
    ],
  },
}

const paintedLookups: PlanLookups = {
  ...lookups,
  painting: async (head) => (head === PAINTING_HEAD ? [PAINTED] : undefined),
}

describe('every mask change previews live in the browser (masks decision 23)', () => {
  it.each(Object.values(EVERY_STEP))(
    'draws a mask layer with a $op step',
    async (part) => {
      const mask: Mask = {
        density: 100,
        steps: part.op === 'shape' ? [part] : [EVERY_STEP.shape, part],
        ...(part.op === 'painting'
          ? { painting: { head: PAINTING_HEAD, count: 1 } }
          : {}),
      }
      const step = createMaskLayerStep(mask)

      const drawn = await browserPlan(
        { canvas: CANVAS, steps: [step] },
        paintedLookups,
        BROWSER_VERSIONS,
      )

      expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
      expect(drawn.steps).toEqual([
        expect.objectContaining({
          stepId: step.id,
          version: MASK_LAYER_VERSION,
        }),
      ])
    },
  )
})

describe('the browser draws a mask layer (masks decision 9)', () => {
  it('draws a mask made from the mask alone', async () => {
    const step = createMaskLayerStep(SHAPED)
    const drawn = await browserPlan(
      { canvas: CANVAS, steps: [step] },
      lookups,
      BROWSER_VERSIONS,
    )

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps).toEqual([
      {
        stepId: step.id,
        step: expect.objectContaining({ kind: 'mask', mask: SHAPED }),
        version: MASK_LAYER_VERSION,
      },
    ])
  })

  it('draws a mask that reads a library image (masks decision 23), and leaves one with no version to the server', async () => {
    const step = createMaskLayerStep(WITH_IMAGE)

    const drawn = await browserPlan(
      { canvas: CANVAS, steps: [step] },
      lookups,
      BROWSER_VERSIONS,
    )
    const none = await browserPlan(
      { canvas: CANVAS, steps: [createMaskLayerStep(SHAPED)] },
      lookups,
      NO_BROWSER_VERSIONS,
    )

    expect(drawn.start.kind).toBe(BrowserStartKind.Canvas)
    expect(drawn.steps).toEqual([
      expect.objectContaining({ stepId: step.id, version: MASK_LAYER_VERSION }),
    ])
    expect(none.start.kind).toBe(BrowserStartKind.Server)
  })
})
