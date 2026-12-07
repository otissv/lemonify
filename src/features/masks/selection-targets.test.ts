import { describe, expect, it } from 'vitest'

import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import {
  colourSources,
  maskDestinations,
  selectionTargets,
} from '@/features/masks/selection-targets'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createMaskLayerStep,
  createPipeline,
  createSharpStep,
} from '@/features/pipeline/pipeline'

describe('the pixel layers a mask can be loaded onto (masks decision 16)', () => {
  it("are those of the same picture, the step's own layer first, none inside an embedded document layer", () => {
    const first = { ...createPixelLayerStep(), name: 'First' }
    const own = { ...createPixelLayerStep(), name: 'Own' }
    const hidden = createPixelLayerStep()
    const pipeline = createPipeline(canvasOfSize(10, 10), [
      first,
      createSharpStep('blur', {}),
      own,
      createEmbeddedDocumentStep([hidden]),
    ])

    expect(selectionTargets(pipeline, own.id)).toEqual([
      { id: own.id, name: 'Own' },
      { id: first.id, name: 'First' },
    ])
  })
})

describe('the steps a mask can be moved or copied to (masks decision 17)', () => {
  it('are the other steps of the same picture, groups opened, none inside an embedded document layer', () => {
    const layer = { ...createPixelLayerStep(), name: 'Photo' }
    const blur = { ...createSharpStep('blur', {}), name: 'Soft' }
    const embedded = {
      ...createEmbeddedDocumentStep([createPixelLayerStep()]),
      name: 'Inset',
    }
    const pipeline = createPipeline(canvasOfSize(10, 10), [
      layer,
      blur,
      embedded,
    ])

    expect(maskDestinations(pipeline, layer.id)).toEqual([
      { id: blur.id, name: 'Soft' },
      { id: embedded.id, name: 'Inset' },
    ])
  })
})

describe('the pixel layers a mask can take Color Range from (masks decision 13)', () => {
  it("are only the layer itself for a layer's own mask that follows it, and every pixel layer of the picture otherwise", () => {
    const sky = {
      ...createPixelLayerStep(),
      name: 'Sky',
      mask: asStepMask(REVEAL_ALL),
    }
    const sea = { ...createPixelLayerStep(), name: 'Sea' }
    const pinned = {
      ...createPixelLayerStep(),
      name: 'Pinned',
      mask: { ...asStepMask(REVEAL_ALL), pinned: true },
    }
    const maskLayer = createMaskLayerStep(REVEAL_ALL)
    const pipeline = createPipeline(canvasOfSize(10, 10), [
      sky,
      sea,
      pinned,
      maskLayer,
    ])

    expect(colourSources(pipeline, sky)).toEqual([{ id: sky.id, name: 'Sky' }])
    expect(colourSources(pipeline, maskLayer)).toEqual([
      { id: sky.id, name: 'Sky' },
      { id: sea.id, name: 'Sea' },
      { id: pinned.id, name: 'Pinned' },
    ])
    expect(colourSources(pipeline, pinned)[0]).toEqual({
      id: pinned.id,
      name: 'Pinned',
    })
    expect(colourSources(pipeline, pinned)).toHaveLength(3)
  })
})
