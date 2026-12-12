import { describe, expect, it } from 'vitest'

import {
  remapStepSources,
  stepOperandSourceIds,
} from '@/features/pipeline/image-operands'
import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'

describe('the depth of a Portrait focus step (AI tools decision 40)', () => {
  const focus = {
    ...createPortraitFocusStep(),
    depth: { digest: 'd'.repeat(64), from: 'a'.repeat(64) },
  }

  it('is kept with the document, not read from the library', () => {
    expect(stepOperandSourceIds(focus)).toEqual([])
    expect(remapStepSources(focus, new Map([['depth', 'copied']]))).toEqual(
      focus,
    )
  })
})
