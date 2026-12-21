import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import type { Selection } from '@/features/painting/selection'
import { canvasOfSize } from '@/features/pipeline/canvas'
import {
  InvalidChangeError,
  applyChange,
  planChange,
} from '@/features/pipeline/document-change'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createPipeline, createSharpStep } from '@/features/pipeline/pipeline'
import type { PipelineStep } from '@/features/pipeline/pipeline'

const SELECTION: Selection = {
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
    { op: 'feather', radius: 2 },
  ],
}

function pipelineWith(step: PipelineStep) {
  return createPipeline(canvasOfSize(10, 10), [step])
}

describe('Mask from selection (masks decisions 11 and 13)', () => {
  it("makes the layer's mask show what is selected, deselects, and undo takes both back", () => {
    const layer = { ...createPixelLayerStep(), selection: SELECTION }
    const pipeline = pipelineWith(layer)
    const change = {
      type: 'mask-from-selection',
      stepId: layer.id,
      hide: false,
    } as const

    const planned = planChange(pipeline, change)

    const { selection: _selection, ...unselected } = layer
    expect(planned?.pipeline.steps[0]).toEqual({
      ...unselected,
      mask: {
        density: 100,
        steps: SELECTION.steps,
        enabled: true,
        pinned: false,
      },
    })
    expect(planned?.patch.forward).toEqual(change)
    expect(
      applyChange(
        planned?.pipeline ?? pipeline,
        planned?.patch.inverse ?? change,
      ),
    ).toEqual(pipeline)
  })

  it('hides what is selected instead, as Hide selection does', () => {
    const layer = { ...createPixelLayerStep(), selection: SELECTION }

    const next = applyChange(pipelineWith(layer), {
      type: 'mask-from-selection',
      stepId: layer.id,
      hide: true,
    })

    expect(next.steps[0]).toMatchObject({
      mask: { steps: [...SELECTION.steps, { op: 'invert' }] },
    })
  })

  it('replaces a mask the layer has already (masks decision 26)', () => {
    const masked = {
      ...createPixelLayerStep(),
      selection: SELECTION,
      mask: { ...asStepMask(REVEAL_ALL), pinned: true },
    }

    const next = applyChange(pipelineWith(masked), {
      type: 'mask-from-selection',
      stepId: masked.id,
      hide: false,
    })

    expect(next.steps[0]).toMatchObject({
      mask: { steps: SELECTION.steps, pinned: false },
    })
  })

  it('refuses a layer with nothing selected, and a step that is not a pixel layer', () => {
    const bare = createPixelLayerStep()
    const blur = createSharpStep('blur', {})
    const change = (stepId: string) =>
      ({ type: 'mask-from-selection', stepId, hide: false }) as const

    expect(() => applyChange(pipelineWith(bare), change(bare.id))).toThrow(
      /Select an area first/,
    )
    expect(() => applyChange(pipelineWith(blur), change(blur.id))).toThrow(
      InvalidChangeError,
    )
  })
})
