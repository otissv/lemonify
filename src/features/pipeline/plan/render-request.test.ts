import { describe, expect, it } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import type {
  BrowserRenderPlan,
  BrowserStep,
} from '@/features/pipeline/plan/browser-plan'
import { createSharpStep } from '@/features/pipeline/pipeline'
import type { SharpStep } from '@/features/pipeline/pipeline'
import {
  StartPictureKind,
  engineRender,
} from '@/features/pipeline/plan/render-request'
import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import { PixelSourceKind } from '@/features/render-engine/renderer'

const BITMAP = { width: 50, height: 25, close: () => undefined }

function plan(overrides: Partial<BrowserRenderPlan>): BrowserRenderPlan {
  return {
    scale: 1,
    start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(40, 30) },
    steps: [],
    pending: [],
    standIns: [],
    waitingLayerIds: [],
    skipped: [],
    ...overrides,
  }
}

/** A browser version that halves the width with one pass, named by the step. */
const HALVE: BrowserVersion = {
  passes: (step, input) => [
    {
      kind: RenderNodeKind.Pass,
      key: `${input.key}>${step.kind}`,
      program: RenderProgram.Copy,
      inputs: [input.key],
      uniforms: [],
      width: Math.max(1, Math.round(input.width / 2)),
      height: input.height,
    },
  ],
}

function stepOf(step: SharpStep): BrowserStep {
  return { stepId: step.id, step, version: HALVE }
}

describe('the render the browser engine draws for a plan (section 4 of the browser preview to-do)', () => {
  it('fills a blank canvas with its background, at the preview scale', () => {
    const canvas = { ...canvasOfSize(4000, 2000), background: '#ff0000' }
    const render = engineRender(
      plan({
        scale: 0.64,
        start: { kind: BrowserStartKind.Canvas, canvas },
      }),
      { kind: StartPictureKind.Canvas },
    )

    expect(render.request.nodes).toEqual([
      {
        kind: RenderNodeKind.Pass,
        key: 'fill:2560x1280:#ff0000',
        program: RenderProgram.Fill,
        inputs: [],
        uniforms: [1, 0, 0, 1],
        width: 2560,
        height: 1280,
      },
    ])
    expect(render.request.target).toBe('fill:2560x1280:#ff0000')
    expect(render.size).toEqual({ width: 4000, height: 2000 })
  })

  it('fills a transparent canvas with nothing', () => {
    const render = engineRender(plan({}), { kind: StartPictureKind.Canvas })

    expect(render.request.nodes[0]).toMatchObject({
      uniforms: [0, 0, 0, 0],
      width: 40,
      height: 30,
    })
  })

  it('starts from a fetched picture, shown at the size of what it is a picture of', () => {
    const render = engineRender(
      plan({
        start: {
          kind: BrowserStartKind.Server,
          throughStepId: 'step-1',
          key: 'k'.repeat(64),
        },
      }),
      {
        kind: StartPictureKind.Bitmap,
        key: 'server:abc',
        bitmap: BITMAP as unknown as ImageBitmap,
        size: { width: 100, height: 50 },
      },
    )

    expect(render.request.nodes).toEqual([
      {
        kind: RenderNodeKind.Image,
        key: 'server:abc',
        source: { kind: PixelSourceKind.Bitmap, bitmap: BITMAP },
      },
    ])
    expect(render.request.target).toBe('server:abc')
    expect(render.size).toEqual({ width: 100, height: 50 })
  })

  it('draws the browser steps after the start, each on the picture before it', () => {
    const blur = createSharpStep('blur', { sigma: 1 })
    const flip = createSharpStep('flip', {})
    const render = engineRender(plan({ steps: [stepOf(blur), stepOf(flip)] }), {
      kind: StartPictureKind.Canvas,
    })

    expect(render.request.nodes.map((node) => node.key)).toEqual([
      'fill:40x30:transparent',
      'fill:40x30:transparent>sharp',
      'fill:40x30:transparent>sharp>sharp',
    ])
    expect(render.request.target).toBe('fill:40x30:transparent>sharp>sharp')
    expect(render.size).toEqual({ width: 10, height: 30 })
  })

  it('gives the size of what the steps make in its own pixels, from the preview scale', () => {
    const render = engineRender(
      plan({
        scale: 0.5,
        start: { kind: BrowserStartKind.Canvas, canvas: canvasOfSize(80, 60) },
        steps: [stepOf(createSharpStep('flip', {}))],
      }),
      { kind: StartPictureKind.Canvas },
    )

    expect(render.size).toEqual({ width: 40, height: 60 })
  })

  it('refuses to draw steps on a fetched picture that is not at the preview scale', () => {
    expect(() =>
      engineRender(
        plan({
          start: { kind: BrowserStartKind.Image, path: '/copy' },
          steps: [stepOf(createSharpStep('flip', {}))],
        }),
        {
          kind: StartPictureKind.Bitmap,
          key: 'image:/copy',
          bitmap: BITMAP as unknown as ImageBitmap,
          size: { width: 4000, height: 2000 },
        },
      ),
    ).toThrow('is not at the preview scale')
  })

  it('refuses a start that is not the one the plan starts from', () => {
    expect(() =>
      engineRender(
        plan({ start: { kind: BrowserStartKind.Image, path: '/copy' } }),
        { kind: StartPictureKind.Canvas },
      ),
    ).toThrow('starts from an image')
  })

  it('refuses a step whose browser version draws nothing', () => {
    const nothing: BrowserVersion = { passes: () => [] }
    const step = createSharpStep('flip', {})
    expect(() =>
      engineRender(
        plan({ steps: [{ stepId: step.id, step, version: nothing }] }),
        {
          kind: StartPictureKind.Canvas,
        },
      ),
    ).toThrow(`The browser version of ${step.id} draws nothing.`)
  })
})
