import { describe, expect, it } from 'vitest'

import { createImageLayerStep } from '@/features/pipeline/layer-kinds'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import { createDocumentLayerStep } from '@/features/pipeline/used-layer-kinds'

import { BRUSH_TOOL } from './brush-tool'
import { ERASER_TOOL } from './eraser-tool'

const OTHER_STEPS = [
  createSharpStep('blur'),
  createGroupStep([]),
  createDocumentLayerStep('d1'),
]

describe('the brush and the eraser', () => {
  it('are two tools, each with its own button and its own options', () => {
    expect(BRUSH_TOOL.id).not.toBe(ERASER_TOOL.id)
    expect([BRUSH_TOOL.label, ERASER_TOOL.label]).toEqual(['Brush', 'Eraser'])
    expect(BRUSH_TOOL.Icon).not.toBe(ERASER_TOOL.Icon)
    expect(BRUSH_TOOL.Options).not.toBe(ERASER_TOOL.Options)
    expect(BRUSH_TOOL.Overlay).not.toBe(ERASER_TOOL.Overlay)
  })

  it('fit an image layer, with or without an image', () => {
    for (const tool of [BRUSH_TOOL, ERASER_TOOL]) {
      expect(
        tool.unusableReason(createImageLayerStep('source')),
      ).toBeUndefined()
      expect(tool.unusableReason(createImageLayerStep())).toBeUndefined()
    }
  })

  it('say why they cannot be used on anything else, or with nothing selected', () => {
    expect(BRUSH_TOOL.unusableReason(undefined)).toBe(
      'Select an image layer to paint on.',
    )
    expect(ERASER_TOOL.unusableReason(undefined)).toBe(
      'Select an image layer to erase.',
    )
    for (const tool of [BRUSH_TOOL, ERASER_TOOL]) {
      for (const step of OTHER_STEPS) {
        expect(tool.unusableReason(step)).toBe(
          'Painting is on the image layers only.',
        )
      }
    }
  })
})
