import { describe, expect, it, vi } from 'vitest'

import { canvasOfSize } from '@/features/pipeline/canvas'
import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import {
  createColourLayerStep,
  createGradientLayerStep,
  createPixelLayerStep,
} from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import {
  THUMBNAIL_MAX_SIZE,
  thumbnailPictures,
  thumbnailSize,
  thumbnailStepIds,
} from '@/features/pipeline/step-thumbnails'
import { TEST_CANVAS, pipelineOf } from '@/test/pipelines'

const LAYER_CANVAS = canvasOfSize(30, 20)
const PAINTING = { head: crypto.randomUUID(), count: 2 }

describe('which steps have a small picture', () => {
  it('is every step that does work and each embedded document layer, at any depth, but not a group', () => {
    const flip = createSharpStep('flip')
    const inGroup = createSharpStep('flop')
    const inner = createSharpStep('negate')
    const group = createGroupStep([inGroup])
    const embedded = createEmbeddedDocumentStep([inner])
    const pipeline = pipelineOf(flip, group, embedded)

    expect(thumbnailStepIds(pipeline.steps)).toEqual([
      flip.id,
      inGroup.id,
      embedded.id,
      inner.id,
    ])
  })
})

describe('the size of a small picture (decision 12 of the browser preview to-do)', () => {
  it('fits inside 96 px, keeping the shape', () => {
    expect(THUMBNAIL_MAX_SIZE).toBe(96)
    expect(thumbnailSize({ width: 4000, height: 3000 })).toEqual({
      width: 96,
      height: 72,
    })
    expect(thumbnailSize({ width: 300, height: 900 })).toEqual({
      width: 32,
      height: 96,
    })
  })

  it('never enlarges a picture already small, and never makes a side of nothing', () => {
    expect(thumbnailSize({ width: 40, height: 96 })).toEqual({
      width: 40,
      height: 96,
    })
    expect(thumbnailSize({ width: 10_000, height: 10 })).toEqual({
      width: 96,
      height: 1,
    })
  })
})

describe('what each small picture shows', () => {
  it('is the picture through each step on the canvas, and before each step asked for', async () => {
    const flip = createSharpStep('flip')
    const extract = createSharpStep('extract')
    const pipeline = pipelineOf(flip, extract)
    const layerCanvas = vi.fn()

    const shown = await thumbnailPictures(
      pipeline,
      { stepIds: [flip.id, extract.id], beforeStepIds: [extract.id] },
      layerCanvas,
    )

    expect(shown).toEqual([
      { stepId: flip.id, picture: { canvas: TEST_CANVAS, steps: [flip] } },
      {
        stepId: extract.id,
        picture: { canvas: TEST_CANVAS, steps: [flip, extract] },
      },
      {
        stepId: extract.id,
        before: true,
        picture: { canvas: TEST_CANVAS, steps: [flip] },
      },
    ])
    expect(layerCanvas).not.toHaveBeenCalled()
  })

  it('has no picture after a step that is off or gone, but shows what a step that is off acts on', async () => {
    const off = { ...createSharpStep('extract'), enabled: false }
    const pipeline = pipelineOf(off)

    const shown = await thumbnailPictures(
      pipeline,
      { stepIds: [off.id, 'gone'], beforeStepIds: [off.id, 'gone'] },
      vi.fn(),
    )

    expect(shown).toEqual([
      { stepId: off.id },
      { stepId: 'gone' },
      {
        stepId: off.id,
        before: true,
        picture: { canvas: TEST_CANVAS, steps: [] },
      },
      { stepId: 'gone', before: true },
    ])
  })

  it('shows a layer on its own, unplaced, on the canvas of what it draws', async () => {
    const layer = { ...createPixelLayerStep('image'), opacity: 0.5, x: 9 }
    const pipeline = pipelineOf(createSharpStep('flip'), layer)
    const layerCanvas = vi.fn(async () => LAYER_CANVAS)

    const [shown] = await thumbnailPictures(
      pipeline,
      { stepIds: [layer.id], beforeStepIds: [] },
      layerCanvas,
    )

    expect(shown).toEqual({
      stepId: layer.id,
      picture: {
        canvas: LAYER_CANVAS,
        steps: [{ ...layer, ...DEFAULT_LAYER_SETTINGS }],
      },
    })
    expect(layerCanvas).toHaveBeenCalledWith(layer)
  })

  it('shows a painted pixel layer on the document’s canvas, where its strokes were made', async () => {
    const layer = { ...createPixelLayerStep('image'), painting: PAINTING }
    const layerCanvas = vi.fn()

    const [shown] = await thumbnailPictures(
      pipelineOf(layer),
      { stepIds: [layer.id], beforeStepIds: [] },
      layerCanvas,
    )

    expect(shown?.picture?.canvas).toEqual(TEST_CANVAS)
    expect(layerCanvas).not.toHaveBeenCalled()
  })

  it('shows a pixel layer with its own mask on the document’s canvas, where the mask lies', async () => {
    const layer = {
      ...createPixelLayerStep('image'),
      x: 9,
      mask: { density: 100, steps: [], enabled: true, pinned: false },
    }
    const layerCanvas = vi.fn()

    const [shown] = await thumbnailPictures(
      pipelineOf(layer),
      { stepIds: [layer.id], beforeStepIds: [] },
      layerCanvas,
    )

    expect(shown?.picture).toEqual({
      canvas: TEST_CANVAS,
      steps: [{ ...layer, ...DEFAULT_LAYER_SETTINGS }],
    })
    expect(layerCanvas).not.toHaveBeenCalled()
  })

  it('shows a fill layer, unplaced, on the document’s canvas, which it covers (fill layers to-do)', async () => {
    const gradient = { ...createGradientLayerStep(), x: 4 }
    const colour = createColourLayerStep()
    const layerCanvas = vi.fn()

    const shown = await thumbnailPictures(
      pipelineOf(gradient, colour),
      { stepIds: [gradient.id, colour.id], beforeStepIds: [] },
      layerCanvas,
    )

    expect(shown.map(({ picture }) => picture?.canvas)).toEqual([
      TEST_CANVAS,
      TEST_CANVAS,
    ])
    expect(shown[0]?.picture?.steps).toEqual([
      { ...gradient, ...DEFAULT_LAYER_SETTINGS },
    ])
    expect(layerCanvas).not.toHaveBeenCalled()
  })

  it('has no picture of a layer with nothing to show', async () => {
    const layer = createPixelLayerStep()
    const [shown] = await thumbnailPictures(
      pipelineOf(layer),
      { stepIds: [layer.id], beforeStepIds: [] },
      async () => undefined,
    )

    expect(shown).toEqual({ stepId: layer.id })
  })

  it('draws a step inside an embedded document layer in that layer’s own picture', async () => {
    const outside = createSharpStep('flip')
    const inner = createSharpStep('negate')
    const embedded = createEmbeddedDocumentStep([inner])
    const pipeline = pipelineOf(outside, embedded)

    const [shown] = await thumbnailPictures(
      pipeline,
      { stepIds: [inner.id], beforeStepIds: [] },
      vi.fn(),
    )

    expect(shown?.picture).toEqual({ canvas: TEST_CANVAS, steps: [inner] })
  })
})
