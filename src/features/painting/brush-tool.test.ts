import { describe, expect, it } from 'vitest'

import { targetToolIds } from '@/features/layer-tools/layer-target'
import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { PIN_MASK_TO_DRAW } from '@/features/masks/mask-tool-reason'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createEmbeddedDocumentStep,
  createGroupStep,
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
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

  it('are listed by a pixel layer, with or without an image, and by no other step (painting decision 39)', () => {
    for (const tool of TOOLS) {
      for (const layer of [
        createPixelLayerStep('source'),
        createPixelLayerStep(),
      ])
        expect(targetToolIds({ kind: 'layer', step: layer })).toContain(tool.id)
      for (const step of OTHER_STEPS)
        expect(targetToolIds({ kind: 'layer', step })).not.toContain(tool.id)
    }
  })

  it('leave the brush and the eraser to paint a mask, but not the smudge, clone or heal (painting decision 27)', () => {
    const mask = {
      kind: 'mask',
      of: 'mask',
      step: createMaskLayerStep(REVEAL_ALL),
    } as const

    expect(targetToolIds(mask)).toEqual(
      expect.arrayContaining([BRUSH_TOOL.id, ERASER_TOOL.id]),
    )
    for (const tool of [SMUDGE_TOOL, CLONE_TOOL, HEAL_TOOL])
      expect(targetToolIds(mask)).not.toContain(tool.id)
    expect(BRUSH_TOOL.unusableReason?.(mask)).toBeUndefined()
  })

  it('ask for a mask that follows an embedded document layer to be pinned before painting it', () => {
    const embedded = {
      ...createEmbeddedDocumentStep([]),
      mask: asStepMask(REVEAL_ALL),
    }

    for (const tool of [BRUSH_TOOL, ERASER_TOOL]) {
      expect(
        tool.unusableReason?.({ kind: 'mask', of: 'mask', step: embedded }),
      ).toBe(PIN_MASK_TO_DRAW)
      expect(
        tool.unusableReason?.({
          kind: 'mask',
          of: 'mask',
          step: { ...embedded, mask: asStepMask(REVEAL_ALL, true) },
        }),
      ).toBeUndefined()
      expect(
        tool.unusableReason?.({ kind: 'layer', step: createPixelLayerStep() }),
      ).toBeUndefined()
    }
  })
})
