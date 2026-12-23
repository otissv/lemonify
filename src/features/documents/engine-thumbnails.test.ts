import { describe, expect, it } from 'vitest'

import { ThumbnailFrom } from '@/features/documents/document-render'
import {
  layerCanvasOf,
  planThumbnails,
  serverAskOf,
  serverThumbnails,
} from '@/features/documents/engine-thumbnails'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { BrowserStartKind } from '@/features/pipeline/plan/browser-plan'
import { NO_BROWSER_VERSIONS } from '@/features/pipeline/plan/browser-versions'
import type { BrowserVersions } from '@/features/pipeline/plan/browser-versions'
import { planKey, planPipeline } from '@/features/pipeline/plan/plan-pipeline'
import type { PlanLookups } from '@/features/pipeline/plan/plan-pipeline'
import { createDocumentLayerStep } from '@/features/pipeline/used-layer-kinds'
import { aiStandIn } from '@/features/ai/ai-stand-ins'
import type { BrowserVersion } from '@/features/render-engine/browser-version'
import { TEST_CANVAS, pipelineOf } from '@/test/pipelines'

const IMAGE = {
  contentHash: 'c'.repeat(64),
  path: '/api/v1/preview-copies/images/image',
  width: 30,
  height: 20,
}
const USED_CANVAS = canvasOfSize(50, 40)

const DRAWN: BrowserVersion = { draw: (_step, input) => input }

/** The browser draws flip and the pixel layer; anything else is the server's. */
const VERSIONS: BrowserVersions = {
  ...NO_BROWSER_VERSIONS,
  sharp: { flip: DRAWN },
  layers: { 'pixel-layer': DRAWN },
}

const LOOKUPS: PlanLookups = {
  aiResultPath: async () => undefined,
  source: async (id) => (id === 'image' ? IMAGE : undefined),
  used: async () => ({ canvas: USED_CANVAS, steps: [] }),
  painting: async () => undefined,
  lut: async () => undefined,
  depth: async () => undefined,
}

describe('which small pictures the browser engine draws (decisions 12 and 36 of the browser preview to-do)', () => {
  it('draws the picture after each step and before each step a tool draws on, from where the canvas picture starts', async () => {
    const layer = createPixelLayerStep('image')
    const flip = createSharpStep('flip')
    const extract = { ...createSharpStep('extract'), enabled: false }
    const pipeline = pipelineOf(layer, flip, extract)

    const planned = await planThumbnails(pipeline, LOOKUPS, VERSIONS)

    expect(
      planned.map(({ stepId, before, from }) => ({ stepId, before, from })),
    ).toEqual([
      { stepId: layer.id, before: undefined, from: ThumbnailFrom.Engine },
      { stepId: flip.id, before: undefined, from: ThumbnailFrom.Engine },
      { stepId: extract.id, before: undefined, from: ThumbnailFrom.None },
      { stepId: extract.id, before: true, from: ThumbnailFrom.Engine },
    ])
    const [own, afterFlip] = planned
    if (own?.from !== ThumbnailFrom.Engine) throw new Error('not drawn')
    expect(own.plan.start).toEqual({
      kind: BrowserStartKind.Canvas,
      canvas: canvasOfSize(IMAGE.width, IMAGE.height),
    })
    if (afterFlip?.from !== ThumbnailFrom.Engine) throw new Error('not drawn')
    expect(afterFlip.plan.steps.map(({ stepId }) => stepId)).toEqual([
      layer.id,
      flip.id,
    ])
  })

  it('leaves a step with no browser version to the server, and draws the steps after it from its picture as tiles', async () => {
    const layer = createPixelLayerStep('image')
    const negate = createSharpStep('negate')
    const flip = createSharpStep('flip')
    const pipeline = pipelineOf(layer, negate, flip)

    const planned = await planThumbnails(pipeline, LOOKUPS, VERSIONS)

    expect(planned.map(({ from }) => from)).toEqual([
      ThumbnailFrom.Engine,
      ThumbnailFrom.Server,
      ThumbnailFrom.Engine,
    ])
    const afterFlip = planned[2]
    if (afterFlip?.from !== ThumbnailFrom.Engine) throw new Error('not drawn')
    const through = await planPipeline(TEST_CANVAS, [layer, negate], LOOKUPS, {
      standIn: aiStandIn,
    })
    expect(afterFlip.plan.start).toEqual({
      kind: BrowserStartKind.Server,
      throughStepId: negate.id,
      key: await planKey(through),
    })
    expect(serverAskOf(planned)).toEqual({
      stepIds: [negate.id],
      beforeStepIds: [],
      tileStepIds: [negate.id],
    })
  })

  it('asks the server for the tiles of each server-only step once, and for nothing when the engine draws every picture', async () => {
    const negate = createSharpStep('negate')
    const first = createSharpStep('flip')
    const second = createSharpStep('flip')
    const withServer = await planThumbnails(
      pipelineOf(negate, first, second),
      LOOKUPS,
      VERSIONS,
    )
    const browserOnly = await planThumbnails(
      pipelineOf(createSharpStep('flip')),
      LOOKUPS,
      VERSIONS,
    )

    expect(serverAskOf(withServer)).toEqual({
      stepIds: [negate.id],
      beforeStepIds: [],
      tileStepIds: [negate.id],
    })
    expect(serverAskOf(browserOnly)).toEqual({
      stepIds: [],
      beforeStepIds: [],
      tileStepIds: [],
    })
  })

  it('has no picture where a step is not set up, as the server has none', async () => {
    const empty = createPixelLayerStep('gone')
    const flip = createSharpStep('flip')
    const planned = await planThumbnails(
      pipelineOf(empty, flip),
      LOOKUPS,
      VERSIONS,
    )

    expect(planned).toEqual([
      { stepId: empty.id, from: ThumbnailFrom.None },
      { stepId: flip.id, from: ThumbnailFrom.None },
    ])
  })
})

describe('the small pictures of a pipeline the browser could not plan', () => {
  it('are all the server’s, after every step and before each step a tool draws on', () => {
    const flip = createSharpStep('flip')
    const extract = createSharpStep('extract')

    expect(serverThumbnails(pipelineOf(flip, extract))).toEqual({
      ask: {
        stepIds: [flip.id, extract.id],
        beforeStepIds: [extract.id],
        tileStepIds: [],
      },
      thumbnails: [
        { stepId: flip.id, from: ThumbnailFrom.Server },
        { stepId: extract.id, from: ThumbnailFrom.Server },
        { stepId: extract.id, before: true, from: ThumbnailFrom.Server },
      ],
    })
  })
})

describe('the canvas of a layer’s own picture in the browser', () => {
  it('is its image’s size, or the canvas of what it uses, or none', async () => {
    const canvasOf = layerCanvasOf(LOOKUPS)

    expect(await canvasOf(createPixelLayerStep('image'))).toEqual(
      canvasOfSize(IMAGE.width, IMAGE.height),
    )
    expect(await canvasOf(createPixelLayerStep('gone'))).toBeUndefined()
    expect(await canvasOf(createPixelLayerStep())).toBeUndefined()
    expect(await canvasOf(createDocumentLayerStep('other'))).toEqual(
      USED_CANVAS,
    )
  })
})
