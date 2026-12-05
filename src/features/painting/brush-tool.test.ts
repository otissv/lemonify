import { describe, expect, it } from 'vitest'

import { createImageLayerStep } from '@/features/pipeline/layer-kinds'
import { createGroupStep, createSharpStep } from '@/features/pipeline/pipeline'
import { createDocumentLayerStep } from '@/features/pipeline/used-layer-kinds'

import { BRUSH_TOOL } from './brush-tool'
import { ERASER_TOOL } from './eraser-tool'
import { CLONE_TOOL, HEAL_TOOL } from './sampled-tools'
import { SMUDGE_TOOL } from './smudge-tool'

const OTHER_STEPS = [
  createSharpStep('blur'),
  createGroupStep([]),
  createDocumentLayerStep('d1'),
]

const TOOLS = [BRUSH_TOOL, ERASER_TOOL, SMUDGE_TOOL, CLONE_TOOL, HEAL_TOOL]

describe('the brush, the eraser, the smudge, the clone and the heal', () => {
  it('are separate tools, each with its own button and its own options', () => {
    expect(TOOLS.map(({ label }) => label)).toEqual([
      'Brush',
      'Eraser',
      'Smudge',
      'Clone',
      'Heal',
    ])
    for (const part of ['id', 'Icon', 'Options', 'Overlay'] as const) {
      expect(new Set(TOOLS.map((tool) => tool[part])).size).toBe(TOOLS.length)
    }
  })

  it('fit an image layer, with or without an image', () => {
    for (const tool of TOOLS) {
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
    expect(SMUDGE_TOOL.unusableReason(undefined)).toBe(
      'Select an image layer to smudge.',
    )
    expect(CLONE_TOOL.unusableReason(undefined)).toBe(
      'Select an image layer to clone on.',
    )
    expect(HEAL_TOOL.unusableReason(undefined)).toBe(
      'Select an image layer to heal.',
    )
    for (const tool of TOOLS) {
      for (const step of OTHER_STEPS) {
        expect(tool.unusableReason(step)).toBe(
          'Painting is on the image layers only.',
        )
      }
    }
  })
})
