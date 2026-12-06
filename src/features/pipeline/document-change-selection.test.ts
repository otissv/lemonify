import { describe, expect, it } from 'vitest'

import { strokeUnderSelection } from '@/features/painting/selection-strokes'
import type { Selection } from '@/features/painting/selection'
import type { Stroke } from '@/features/painting/stroke'
import {
  DocumentChangeSchema,
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import type { PixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep, findStep } from '@/features/pipeline/pipeline'
import type { Pipeline } from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'

const LAYER = createPixelLayerStep('source-1')
const SELECTION: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [1, 1], to: [5, 5] },
    },
  ],
}

const STROKE: Stroke = {
  id: '11111111-1111-4111-8111-111111111111',
  tool: 'paint',
  colour: '#ff0000',
  brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [0, 3, 1],
    [9, 3, 1],
  ],
  clip: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
}

function layerOf(pipeline: Pipeline): PixelLayerStep {
  const found = findStep(pipeline, LAYER.id)?.step
  if (found?.kind !== 'pixel-layer') throw new Error('No pixel layer.')
  return found
}

function selected(): Pipeline {
  return applyChange(pipelineOf(LAYER), {
    type: 'set-selection',
    stepId: LAYER.id,
    selection: SELECTION,
  })
}

describe('a selection on a pixel layer (painting decisions 36 and 41)', () => {
  it('is set as one change, which undo takes back to the selection before', () => {
    const planned = planChange(pipelineOf(LAYER), {
      type: 'set-selection',
      stepId: LAYER.id,
      selection: SELECTION,
    })

    expect(planned && layerOf(planned.pipeline).selection).toEqual(SELECTION)
    expect(planned?.patch.inverse).toEqual({
      type: 'set-selection',
      stepId: LAYER.id,
      selection: null,
    })
  })

  it('is taken away with a null selection', () => {
    const cleared = applyChange(selected(), {
      type: 'set-selection',
      stepId: LAYER.id,
      selection: null,
    })

    expect(layerOf(cleared).selection).toBeUndefined()
  })

  it('is refused on a step that is not a pixel layer, and when it is not valid', () => {
    const sharp = createSharpStep('blur')
    expect(() =>
      applyChange(pipelineOf(LAYER, sharp), {
        type: 'set-selection',
        stepId: sharp.id,
        selection: SELECTION,
      }),
    ).toThrow(InvalidChangeError)
    expect(
      DocumentChangeSchema.safeParse({
        type: 'set-selection',
        stepId: LAYER.id,
        selection: { steps: [{ op: 'invert' }] },
      }).success,
    ).toBe(false)
  })

  it('goes with each stroke painted under it, which keeps it however the selection changes after', () => {
    const under = strokeUnderSelection(STROKE, layerOf(selected()))

    expect(under.selection).toEqual(SELECTION)
    expect(strokeUnderSelection(under, LAYER).selection).toBeUndefined()
    expect(() =>
      applyChange(selected(), {
        type: 'add-stroke',
        stepId: LAYER.id,
        stroke: under,
      }),
    ).not.toThrow()
  })

  it('refuses a stroke painted under another selection than the layer has', () => {
    expect(() =>
      applyChange(selected(), {
        type: 'add-stroke',
        stepId: LAYER.id,
        stroke: STROKE,
      }),
    ).toThrow(
      'The selection changed while the stroke was painted. Paint it again.',
    )
    expect(() =>
      applyChange(pipelineOf(LAYER), {
        type: 'add-stroke',
        stepId: LAYER.id,
        stroke: { ...STROKE, selection: SELECTION },
      }),
    ).toThrow(InvalidChangeError)
  })

  it('clears inside the selection with a clear stroke, refused when nothing is selected', () => {
    const clear: Stroke = { id: STROKE.id, tool: 'clear', clip: STROKE.clip }
    expect(() =>
      applyChange(selected(), {
        type: 'add-stroke',
        stepId: LAYER.id,
        stroke: strokeUnderSelection(clear, layerOf(selected())),
      }),
    ).not.toThrow()
    expect(() =>
      applyChange(pipelineOf(LAYER), {
        type: 'add-stroke',
        stepId: LAYER.id,
        stroke: clear,
      }),
    ).toThrow('Select an area to delete first.')
  })
})
