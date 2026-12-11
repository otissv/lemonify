import { describe, expect, it } from 'vitest'

import {
  remapStepSources,
  stepOperandSourceIds,
} from '@/features/pipeline/image-operands'
import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'

describe('the depth image of a Portrait focus step', () => {
  const focus = {
    ...createPortraitFocusStep(),
    depth: { sourceId: 'depth', from: 'a'.repeat(64) },
  }

  it('is one of the library images the step reads, so it is checked, kept and carried with the document', () => {
    expect(stepOperandSourceIds(focus)).toEqual(['depth'])
    expect(stepOperandSourceIds(createPortraitFocusStep())).toEqual([])
  })

  it('is renamed when the document moves where its images have other ids', () => {
    expect(remapStepSources(focus, new Map([['depth', 'copied']]))).toEqual({
      ...focus,
      depth: { ...focus.depth, sourceId: 'copied' },
    })
  })
})
