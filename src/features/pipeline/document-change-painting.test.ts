import { describe, expect, it } from 'vitest'

import {
  DocumentChangeSchema,
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import type { DocumentChange } from '@/features/pipeline/document-change'
import {
  createDocumentLayerStep,
  createImageLayerStep,
} from '@/features/pipeline/layer-kinds'
import type { ImageLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep, findStep } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { Stroke } from '@/features/painting/stroke'
import { pipelineOf } from '@/test/pipelines'

const LAYER = createImageLayerStep('source-1')
const FIRST = '11111111-1111-4111-8111-111111111111'
const SECOND = '22222222-2222-4222-8222-222222222222'

function stroke(id: string): Stroke {
  return {
    id,
    tool: 'paint',
    colour: '#ff0000',
    brush: { size: 10, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
    points: [
      [1, 1, 1],
      [5, 5, 1],
    ],
    clip: [
      [0, 0],
      [10, 0],
      [10, 10],
      [0, 10],
    ],
  }
}

function addStroke(id: string, stepId = LAYER.id): DocumentChange {
  return { type: 'add-stroke', stepId, stroke: stroke(id) }
}

function layerOf(pipeline: Pipeline, id = LAYER.id): ImageLayerStep {
  const found = findStep(pipeline, id)?.step
  if (found?.kind !== 'image-layer') throw new Error('No image layer.')
  return found
}

function painted(): Pipeline {
  return applyChange(
    applyChange(pipelineOf(LAYER), addStroke(FIRST)),
    addStroke(SECOND),
  )
}

const FILL: Stroke = {
  id: '33333333-3333-4333-8333-333333333333',
  tool: 'fill',
  colour: '#00ff00',
  opacity: 100,
  outline: [
    [1, 1],
    [8, 1],
    [4, 8],
  ],
  clip: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
}

describe('a fill added to a painting (agent painting decision 4)', () => {
  it('is an add-stroke change like any stroke, and undo takes it back', () => {
    const pipeline: Pipeline = pipelineOf(LAYER)
    const change = DocumentChangeSchema.parse({
      type: 'add-stroke',
      stepId: LAYER.id,
      stroke: FILL,
    })

    const planned = planChange(pipeline, change)

    const painted =
      planned === null ? undefined : findStep(planned.pipeline, LAYER.id)?.step
    expect(painted).toMatchObject({ painting: { head: FILL.id, count: 1 } })
    const undone =
      planned === null
        ? pipeline
        : applyChange(planned.pipeline, planned.patch.inverse)
    expect(findStep(undone, LAYER.id)?.step).not.toHaveProperty('painting')
  })
})

describe('painting an image layer', () => {
  it('points the layer at its newest stroke and counts its strokes', () => {
    const once = applyChange(pipelineOf(LAYER), addStroke(FIRST))
    expect(layerOf(once).painting).toEqual({ head: FIRST, count: 1 })

    expect(layerOf(painted()).painting).toEqual({ head: SECOND, count: 2 })
  })

  it('records only which stroke was added, not the stroke, so the Edit history stays small', () => {
    const planned = planChange(layerOfPipeline(FIRST), addStroke(SECOND))

    expect(planned?.patch).toEqual({
      forward: {
        type: 'set-painting',
        stepId: LAYER.id,
        painting: { head: SECOND, count: 2 },
      },
      inverse: {
        type: 'set-painting',
        stepId: LAYER.id,
        painting: { head: FIRST, count: 1 },
      },
    })
    expect(JSON.stringify(planned?.patch)).not.toContain('points')
  })

  it('undoes the first stroke back to an unpainted layer, and redoes it', () => {
    const planned = planChange(pipelineOf(LAYER), addStroke(FIRST))
    if (planned === null) throw new Error('Nothing planned.')

    const undone = applyChange(planned.pipeline, planned.patch.inverse)
    expect(layerOf(undone).painting).toBeUndefined()
    expect(
      layerOf(applyChange(undone, planned.patch.forward)).painting,
    ).toEqual({
      head: FIRST,
      count: 1,
    })
  })

  it('clears the painting as one change that undo puts back', () => {
    const planned = planChange(painted(), {
      type: 'clear-painting',
      stepId: LAYER.id,
    })
    if (planned === null) throw new Error('Nothing planned.')

    expect(layerOf(planned.pipeline).painting).toBeUndefined()
    expect(
      layerOf(applyChange(planned.pipeline, planned.patch.inverse)).painting,
    ).toEqual({
      head: SECOND,
      count: 2,
    })
  })

  it('records nothing when clearing a layer that has no painting', () => {
    expect(
      planChange(pipelineOf(LAYER), {
        type: 'clear-painting',
        stepId: LAYER.id,
      }),
    ).toBeNull()
  })

  it('keeps the painting when the image is replaced or taken away (decisions 8 and 19)', () => {
    const replaced = applyChange(painted(), {
      type: 'set-image',
      stepId: LAYER.id,
      sourceId: 'source-2',
    })
    expect(layerOf(replaced)).toMatchObject({
      sourceId: 'source-2',
      painting: { head: SECOND, count: 2 },
    })

    const emptied = applyChange(painted(), {
      type: 'set-image',
      stepId: LAYER.id,
      sourceId: null,
    })
    expect(layerOf(emptied).sourceId).toBeUndefined()
    expect(layerOf(emptied).painting).toEqual({ head: SECOND, count: 2 })
  })

  it('paints an empty image layer (decision 12)', () => {
    const empty = createImageLayerStep()

    const next = applyChange(pipelineOf(empty), addStroke(FIRST, empty.id))

    expect(layerOf(next, empty.id).painting).toEqual({ head: FIRST, count: 1 })
  })

  it('refuses painting on anything but an image layer (decision 5)', () => {
    const blur = createSharpStep('blur', { sigma: 1 })
    const used = createDocumentLayerStep('6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11')

    for (const step of [blur, used]) {
      const pipeline = pipelineOf(LAYER, step)
      for (const change of [
        addStroke(FIRST, step.id),
        { type: 'clear-painting', stepId: step.id } as const,
        {
          type: 'set-painting',
          stepId: step.id,
          painting: { head: FIRST, count: 1 },
        } as const,
      ]) {
        expect(() => applyChange(pipeline, change)).toThrow(
          new InvalidChangeError('Painting is on the image layers only.'),
        )
      }
    }
  })

  it('refuses a stroke that is not valid, naming the field', () => {
    const checked = DocumentChangeSchema.safeParse({
      ...addStroke(FIRST),
      stroke: { ...stroke(FIRST), colour: 'red' },
    })

    expect(checked.success).toBe(false)
    expect(checked.error?.issues[0]?.path).toEqual(['stroke', 'colour'])
  })
})

function layerOfPipeline(head: string): Pipeline {
  return applyChange(pipelineOf(LAYER), addStroke(head))
}
