import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import type { Stroke } from '@/features/painting/stroke'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import {
  BROWSER_VERSIONS,
  NO_BROWSER_VERSIONS,
} from '@/features/pipeline/plan/browser-versions'
import {
  LiveStrokeOn,
  drawsLive,
  isSavedIn,
  withLiveStrokes,
} from '@/features/pipeline/plan/live-stroke'
import type { Mask } from '@/features/masks/mask'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'
import {
  MASK_LAYER_VERSION,
  PIXEL_LAYER_VERSION,
  PICTURE_VERSION,
  STEP_MASK_VERSION,
} from '@/features/render-engine/versions/layer-versions'
import {
  PAINT_VERSION,
  SMUDGE_VERSION,
} from '@/features/render-engine/versions/stroke-versions'

const CLIP: Stroke['clip'] = [
  [0, 0],
  [10, 0],
  [10, 10],
  [0, 10],
]

function paint(id: string): Stroke {
  return {
    tool: 'paint',
    id,
    colour: '#ff0000',
    brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [[1, 1, 1]],
    clip: CLIP,
  }
}

const SAVED: PaintStroke = {
  stroke: paint('00000000-0000-4000-8000-000000000001'),
  digest: 'saved',
}
const DRAWING = paint('00000000-0000-4000-8000-000000000002')

function layerStep(
  stepId: string,
  painting: PaintStroke[] = [SAVED],
): BrowserStep {
  return {
    stepId,
    step: {
      kind: 'layer',
      ...DEFAULT_LAYER_SETTINGS,
      path: '/image',
      painting,
    },
    version: PIXEL_LAYER_VERSION,
    strokes: painting.map(() => PAINT_VERSION),
  }
}

function planOf(steps: BrowserStep[]): BrowserRenderPlan {
  return {
    start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(10, 10) },
    steps,
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    depthSteps: [],
    skipped: [],
  }
}

describe('the stroke being drawn, drawn by the engine (section 5.2 of the browser preview to-do)', () => {
  it("is added to its layer's painting after the strokes saved, with its tool's version", () => {
    const plan = planOf([layerStep('layer')])
    const drawn = withLiveStrokes(plan, [
      { stepId: 'layer', on: LiveStrokeOn.Layer, stroke: DRAWING, revision: 3 },
    ])

    const [step] = drawn?.steps ?? []
    expect(step?.strokes).toEqual([PAINT_VERSION, PAINT_VERSION])
    expect(step?.step).toMatchObject({
      painting: [SAVED, { stroke: DRAWING, digest: expect.any(String) }],
    })
  })

  it('is named anew at each change, so the engine draws it again, and by the painting under it', () => {
    const plan = planOf([layerStep('layer')])
    const digestAt = (revision: number, steps = [layerStep('layer')]) => {
      const [step] =
        withLiveStrokes(planOf(steps), [
          {
            stepId: 'layer',
            on: LiveStrokeOn.Layer,
            stroke: DRAWING,
            revision,
          },
        ])?.steps ?? []
      return step?.step.kind === 'layer'
        ? step.step.painting?.at(-1)?.digest
        : undefined
    }
    expect(digestAt(1)).not.toBe(digestAt(2))
    expect(digestAt(1)).not.toBe(
      digestAt(1, [layerStep('layer', [{ ...SAVED, digest: 'other' }])]),
    )
    expect(plan.steps[0]?.strokes).toHaveLength(1)
  })

  it('is found on a layer inside a picture of its own', () => {
    const picture: BrowserStep = {
      stepId: 'picture',
      step: {
        kind: 'embedded-document',
        input: { kind: 'canvas', canvas: canvasOfSize(10, 10) },
        steps: [],
        ...DEFAULT_LAYER_SETTINGS,
      },
      version: PICTURE_VERSION,
      inner: [layerStep('inner')],
    }
    const drawn = withLiveStrokes(planOf([picture]), [
      { stepId: 'inner', on: LiveStrokeOn.Layer, stroke: DRAWING, revision: 1 },
    ])
    expect(drawn?.steps[0]?.inner?.[0]?.strokes).toHaveLength(2)
  })

  it('is found on the base of a clip and on a step clipped to it (masks decision 14)', () => {
    const clip: BrowserStep = {
      stepId: 'base',
      step: {
        kind: 'clipped',
        base: [layerStep('base').step],
        baseStepIds: ['base'],
        steps: [layerStep('top').step],
        stepIds: ['top'],
      },
      version: PICTURE_VERSION,
      base: [layerStep('base')],
      inner: [layerStep('top')],
    }

    const onBase = withLiveStrokes(planOf([clip]), [
      { stepId: 'base', on: LiveStrokeOn.Layer, stroke: DRAWING, revision: 1 },
    ])
    const onTop = withLiveStrokes(planOf([clip]), [
      { stepId: 'top', on: LiveStrokeOn.Layer, stroke: DRAWING, revision: 1 },
    ])

    expect(onBase?.steps[0]?.base?.[0]?.strokes).toHaveLength(2)
    expect(onBase?.steps[0]?.inner?.[0]?.strokes).toHaveLength(1)
    expect(onTop?.steps[0]?.inner?.[0]?.strokes).toHaveLength(2)
    expect(onTop?.steps[0]?.base?.[0]?.strokes).toHaveLength(1)
  })

  it('leaves the plan as it is once the stroke is saved in it', () => {
    const plan = planOf([
      layerStep('layer', [SAVED, { stroke: DRAWING, digest: 'kept' }]),
    ])
    expect(
      withLiveStrokes(plan, [
        {
          stepId: 'layer',
          on: LiveStrokeOn.Layer,
          stroke: DRAWING,
          revision: 9,
        },
      ]),
    ).toBe(plan)
  })

  it('is not drawn by the engine when the browser does not draw its layer, or not with its tool', () => {
    const plan = planOf([layerStep('layer')])
    const live = {
      stepId: 'other',
      on: LiveStrokeOn.Layer,
      stroke: DRAWING,
      revision: 1,
    }
    expect(withLiveStrokes(plan, [live])).toBeUndefined()
    expect(drawsLive(plan, [live])).toBe(false)
    expect(
      withLiveStrokes(
        plan,
        [{ ...live, stepId: 'layer' }],
        NO_BROWSER_VERSIONS,
      ),
    ).toBeUndefined()
    expect(drawsLive(plan, [{ ...live, stepId: 'layer' }])).toBe(true)
  })

  it('draws a smudge being drawn with the smudge version', () => {
    const smudge: Stroke = {
      tool: 'smudge',
      id: DRAWING.id,
      strength: 50,
      brush: { size: 4, hardness: 100, spacing: 10 },
      points: [[1, 1, 1]],
      clip: CLIP,
    }
    const [step] =
      withLiveStrokes(
        planOf([layerStep('layer')]),
        [
          {
            stepId: 'layer',
            on: LiveStrokeOn.Layer,
            stroke: smudge,
            revision: 1,
          },
        ],
        BROWSER_VERSIONS,
      )?.steps ?? []
    expect(step?.strokes?.at(-1)).toBe(SMUDGE_VERSION)
  })

  it('draws the strokes drawn and not yet saved one on another, in the order they were drawn', () => {
    const next = paint('00000000-0000-4000-8000-000000000003')
    const [step] =
      withLiveStrokes(planOf([layerStep('layer')]), [
        {
          stepId: 'layer',
          on: LiveStrokeOn.Layer,
          stroke: DRAWING,
          revision: 4,
        },
        { stepId: 'layer', on: LiveStrokeOn.Layer, stroke: next, revision: 1 },
      ])?.steps ?? []
    const painting =
      step?.step.kind === 'layer' ? step.step.painting : undefined
    expect(painting?.map(({ stroke }) => stroke.id)).toEqual([
      SAVED.stroke.id,
      DRAWING.id,
      next.id,
    ])
    expect(new Set(painting?.map(({ digest }) => digest)).size).toBe(3)
    expect(step?.strokes).toHaveLength(3)
  })

  it('leaves out a stroke the plan has saved, and draws the ones after it', () => {
    const next = paint('00000000-0000-4000-8000-000000000003')
    const plan = planOf([
      layerStep('layer', [SAVED, { stroke: DRAWING, digest: 'kept' }]),
    ])
    const [step] =
      withLiveStrokes(plan, [
        {
          stepId: 'layer',
          on: LiveStrokeOn.Layer,
          stroke: DRAWING,
          revision: 4,
        },
        { stepId: 'layer', on: LiveStrokeOn.Layer, stroke: next, revision: 1 },
      ])?.steps ?? []
    const painting =
      step?.step.kind === 'layer' ? step.step.painting : undefined
    expect(painting?.map(({ stroke }) => stroke.id)).toEqual([
      SAVED.stroke.id,
      DRAWING.id,
      next.id,
    ])
  })

  it('leaves the plan as it is with no strokes being drawn', () => {
    const plan = planOf([layerStep('layer')])
    expect(withLiveStrokes(plan, [])).toBe(plan)
  })

  it('says whether the plan has a stroke saved, on its layer at any depth', () => {
    const plan = planOf([
      layerStep('layer', [SAVED, { stroke: DRAWING, digest: 'kept' }]),
    ])
    expect(
      isSavedIn(plan, {
        stepId: 'layer',
        on: LiveStrokeOn.Layer,
        stroke: DRAWING,
        revision: 1,
      }),
    ).toBe(true)
    expect(
      isSavedIn(planOf([layerStep('layer')]), {
        stepId: 'layer',
        on: LiveStrokeOn.Layer,
        stroke: DRAWING,
        revision: 1,
      }),
    ).toBe(false)
    expect(
      isSavedIn(plan, {
        stepId: 'other',
        on: LiveStrokeOn.Layer,
        stroke: DRAWING,
        revision: 1,
      }),
    ).toBe(false)
  })
})

const SHAPE_MASK: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
  ],
}
const PAINTED_MASK: Mask = {
  density: 100,
  painting: { head: SAVED.stroke.id, count: 1 },
  steps: [{ op: 'painting' }],
}

function maskLayerStep(mask: Mask, painting?: PaintStroke[]): BrowserStep {
  return {
    stepId: 'mask-layer',
    step: {
      kind: 'mask',
      mask,
      space: { width: 10, height: 10 },
      images: {},
      ...(painting === undefined ? {} : { painting }),
    },
    version: MASK_LAYER_VERSION,
  }
}

function maskedLayerStep(mask: Mask, painting?: PaintStroke[]): BrowserStep {
  return {
    stepId: 'layer',
    step: {
      kind: 'masked',
      mask: {
        mask,
        canvas: { width: 10, height: 10 },
        images: {},
        ...(painting === undefined ? {} : { painting }),
      },
      steps: [layerStep('layer').step],
      stepIds: ['layer'],
    },
    version: STEP_MASK_VERSION,
    inner: [layerStep('layer')],
  }
}

function maskOf(step: BrowserStep | undefined): {
  mask: Mask
  painting?: ReadonlyArray<PaintStroke>
} {
  if (step?.step.kind === 'mask') return step.step
  if (step?.step.kind === 'masked') return step.step.mask
  throw new Error('Not a mask.')
}

describe('a stroke being painted on a mask, drawn by the engine (masks decision 23)', () => {
  it("is added to a mask layer's painting, which the mask then reads", () => {
    const drawn = withLiveStrokes(planOf([maskLayerStep(SHAPE_MASK)]), [
      {
        stepId: 'mask-layer',
        on: LiveStrokeOn.Mask,
        stroke: DRAWING,
        revision: 2,
      },
    ])
    const { mask, painting } = maskOf(drawn?.steps[0])
    expect(painting?.map(({ stroke }) => stroke.id)).toEqual([DRAWING.id])
    expect(mask.steps.at(-1)).toEqual({ op: 'painting' })
    expect(mask.painting).toEqual({ head: DRAWING.id, count: 1 })
  })

  it("is added after the strokes saved on a step's own mask, leaving the step's layer as it is", () => {
    const drawn = withLiveStrokes(
      planOf([maskedLayerStep(PAINTED_MASK, [SAVED])]),
      [
        {
          stepId: 'layer',
          on: LiveStrokeOn.Mask,
          stroke: DRAWING,
          revision: 1,
        },
      ],
    )
    const [step] = drawn?.steps ?? []
    const { mask, painting } = maskOf(step)
    expect(painting?.map(({ stroke }) => stroke.id)).toEqual([
      SAVED.stroke.id,
      DRAWING.id,
    ])
    expect(mask.steps).toEqual([{ op: 'painting' }])
    expect(mask.painting).toEqual({ head: DRAWING.id, count: 2 })
    expect(step?.inner?.[0]?.strokes).toHaveLength(1)
  })

  it('is named anew at each change and by the painting under it', () => {
    const digestAt = (revision: number, under: PaintStroke[]) =>
      maskOf(
        withLiveStrokes(planOf([maskLayerStep(PAINTED_MASK, under)]), [
          {
            stepId: 'mask-layer',
            on: LiveStrokeOn.Mask,
            stroke: DRAWING,
            revision,
          },
        ])?.steps[0],
      ).painting?.at(-1)?.digest
    expect(digestAt(1, [SAVED])).not.toBe(digestAt(2, [SAVED]))
    expect(digestAt(1, [SAVED])).not.toBe(
      digestAt(1, [{ ...SAVED, digest: 'other' }]),
    )
  })

  it("is not put on the layer's own painting, nor a layer stroke on its mask", () => {
    const masked = planOf([maskedLayerStep(SHAPE_MASK)])
    const onLayer = withLiveStrokes(masked, [
      { stepId: 'layer', on: LiveStrokeOn.Layer, stroke: DRAWING, revision: 1 },
    ])
    expect(maskOf(onLayer?.steps[0]).painting).toBeUndefined()
    expect(onLayer?.steps[0]?.inner?.[0]?.strokes).toHaveLength(2)
    expect(
      withLiveStrokes(planOf([layerStep('layer')]), [
        {
          stepId: 'layer',
          on: LiveStrokeOn.Mask,
          stroke: DRAWING,
          revision: 1,
        },
      ]),
    ).toBeUndefined()
  })

  it('leaves the plan as it is once the stroke is saved on the mask', () => {
    const plan = planOf([
      maskLayerStep(PAINTED_MASK, [SAVED, { stroke: DRAWING, digest: 'kept' }]),
    ])
    const live = {
      stepId: 'mask-layer',
      on: LiveStrokeOn.Mask,
      stroke: DRAWING,
      revision: 5,
    }
    expect(withLiveStrokes(plan, [live])).toBe(plan)
    expect(isSavedIn(plan, live)).toBe(true)
  })

  it('is not drawn by the engine when it is not a plain brush stroke', () => {
    const live = {
      stepId: 'mask-layer',
      on: LiveStrokeOn.Mask,
      stroke: { ...DRAWING, tool: 'eraser' } as Stroke,
      revision: 1,
    }
    expect(drawsLive(planOf([maskLayerStep(SHAPE_MASK)]), [live])).toBe(false)
  })
})
