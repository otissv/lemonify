import { describe, expect, it } from 'vitest'

import { DEFAULT_LAYER_SETTINGS } from '@/features/pipeline/layer'
import {
  COLOUR_LAYER_KIND,
  GRADIENT_LAYER_KIND,
  DOCUMENT_LAYER_KIND,
  PIXEL_LAYER_KIND,
  INPUT_LAYER_KIND,
  LAYER_KINDS,
  WORKFLOW_LAYER_KIND,
  createDocumentLayerStep,
  createPixelLayerStep,
  createWorkflowLayerStep,
  isLayerStep,
  layerKind,
} from '@/features/pipeline/layer-kinds'
import { layerNames } from '@/features/pipeline/layer-names'
import { PipelineSchema, createSharpStep } from '@/features/pipeline/pipeline'
import { TEST_CANVAS, pipelineOf } from '@/test/pipelines'

const IMAGES = new Map([['a', 'hash-a']])

function lookup(images: Record<string, { path: string; contentHash: string }>) {
  return (id: string) => Promise.resolve(images[id])
}

describe('the layer kinds', () => {
  it('has the image, input, document and workflow layers', () => {
    expect(Object.keys(LAYER_KINDS)).toEqual([
      PIXEL_LAYER_KIND,
      INPUT_LAYER_KIND,
      DOCUMENT_LAYER_KIND,
      WORKFLOW_LAYER_KIND,
      GRADIENT_LAYER_KIND,
      COLOUR_LAYER_KIND,
    ])
    expect(PIXEL_LAYER_KIND).toBe('pixel-layer')
    expect(DOCUMENT_LAYER_KIND).toBe('document-layer')
    expect(WORKFLOW_LAYER_KIND).toBe('workflow-layer')
  })

  it('tells a layer of any kind from other steps', () => {
    expect(isLayerStep(createPixelLayerStep('a'))).toBe(true)
    expect(isLayerStep(createDocumentLayerStep('d1'))).toBe(true)
    expect(isLayerStep(createWorkflowLayerStep('w1'))).toBe(true)
    expect(isLayerStep(createSharpStep('blur'))).toBe(false)
  })

  it('accepts a pixel layer with no image yet, and refuses a kind it does not know', () => {
    const empty = createPixelLayerStep()
    expect(empty.sourceId).toBeUndefined()
    expect(PipelineSchema.safeParse(pipelineOf(empty)).success).toBe(true)

    const unknown = { ...createPixelLayerStep('a'), kind: 'text' }
    const old = { ...createPixelLayerStep('a'), kind: 'layer' }
    for (const step of [unknown, old]) {
      expect(
        PipelineSchema.safeParse({ ...pipelineOf(), steps: [step] }).success,
      ).toBe(false)
    }
  })

  it('refuses a layer with an empty image id or a field it does not have', () => {
    for (const extra of [{ sourceId: '' }, { colour: 'red' }]) {
      const step = { ...createPixelLayerStep('a'), ...extra }
      expect(
        PipelineSchema.safeParse({ ...pipelineOf(), steps: [step] }).success,
      ).toBe(false)
    }
  })

  describe('the pixel layer', () => {
    const kind = LAYER_KINDS[PIXEL_LAYER_KIND]

    it('is called a pixel layer', () => {
      expect(kind.title).toBe('Pixel layer')
    })

    it('owns the image it draws, and none when it is empty', () => {
      expect(kind.sourceIds(createPixelLayerStep('a'))).toEqual(['a'])
      expect(kind.sourceIds(createPixelLayerStep())).toEqual([])
    })

    it('names its image by another id, and leaves an empty layer as it is', () => {
      const layer = createPixelLayerStep('a')
      expect(kind.withSourceIds(layer, IMAGES)).toEqual({
        ...layer,
        sourceId: 'hash-a',
      })
      const empty = createPixelLayerStep()
      expect(kind.withSourceIds(empty, IMAGES)).toEqual(empty)
      expect(() =>
        kind.withSourceIds(createPixelLayerStep('missing'), IMAGES),
      ).toThrow(RangeError)
    })

    it('is always set up, with or without an image', () => {
      expect(kind.problem(createPixelLayerStep('a'))).toBeUndefined()
      expect(kind.problem(createPixelLayerStep())).toBeUndefined()
    })

    it('says what a row shows: the image, what differs from the defaults, or that it is empty or gone', () => {
      const layer = createPixelLayerStep('a')
      const named = layerNames({
        documents: [],
        workflows: [],
        sources: [{ id: 'a', fileName: 'logo.png' }],
      })
      const none = layerNames({ documents: [], workflows: [], sources: [] })
      expect(kind.display(layer, named)).toEqual({
        text: 'logo.png',
        problem: false,
      })
      expect(
        kind.display({ ...layer, opacity: 50, blend: 'multiply' }, named).text,
      ).toBe('logo.png · 50% · multiply')
      expect(kind.display(layer, none)).toEqual({
        text: 'Image not available',
        problem: true,
      })
      expect(kind.display(createPixelLayerStep(), none)).toEqual({
        text: 'No image yet',
        problem: false,
      })
    })

    it('plans to draw the image from its file, keyed by its content', async () => {
      const layer = { ...createPixelLayerStep('a'), opacity: 40 }
      const plan = await kind.plan(
        layer,
        lookup({ a: { path: '/data/a', contentHash: 'hash-a' } }),
        TEST_CANVAS,
      )
      expect(plan).toEqual({
        state: 'ready',
        path: '/data/a',
        identity: { ...layer, sourceId: 'hash-a' },
      })
    })

    it('plans to skip an empty layer without saying anything, and to report a missing image', async () => {
      expect(
        await kind.plan(createPixelLayerStep(), lookup({}), TEST_CANVAS),
      ).toEqual({
        state: 'empty',
      })
      expect(
        await kind.plan(createPixelLayerStep('a'), lookup({}), TEST_CANVAS),
      ).toEqual({
        state: 'gone',
      })
    })

    it('starts with the default settings, switched on', () => {
      expect(createPixelLayerStep('a')).toEqual({
        id: expect.any(String),
        kind: PIXEL_LAYER_KIND,
        sourceId: 'a',
        enabled: true,
        ...DEFAULT_LAYER_SETTINGS,
      })
    })
  })

  it('finds the kind of a layer step', () => {
    expect(layerKind(createPixelLayerStep('a')).title).toBe('Pixel layer')
    expect(layerKind(createDocumentLayerStep('d1')).title).toBe(
      'Document layer',
    )
    expect(layerKind(createWorkflowLayerStep('w1')).title).toBe(
      'Workflow layer',
    )
  })
})
