import { describe, expect, it } from 'vitest'

import { remapLutIds, stepLutIds } from '@/features/luts/lut-ids'
import { createLutStep } from '@/features/luts/lut-step'
import {
  createEmbeddedDocumentStep,
  createGroupStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import { pipelineOf } from '@/test/pipelines'

describe('stepLutIds', () => {
  it('lists each LUT once, from groups, embedded documents and steps that are off', () => {
    const steps = [
      createSharpStep('flip'),
      createLutStep(),
      createLutStep('a'),
      createGroupStep([{ ...createLutStep('b'), enabled: false }]),
      createEmbeddedDocumentStep([createLutStep('a'), createLutStep('c')]),
    ]
    expect(stepLutIds(steps)).toEqual(['a', 'b', 'c'])
  })
})

describe('remapLutIds', () => {
  it('names each LUT anew at any depth, leaving steps with none as they are', () => {
    const pipeline = pipelineOf(
      createLutStep('a'),
      createLutStep(),
      createGroupStep([createLutStep('b')]),
      createEmbeddedDocumentStep([createLutStep('a')]),
    )

    const made = remapLutIds(
      pipeline,
      new Map([
        ['a', 'x'],
        ['b', 'y'],
      ]),
    )

    expect(stepLutIds(made.steps)).toEqual(['x', 'y'])
  })

  it('refuses a LUT it has no name for', () => {
    expect(() =>
      remapLutIds(pipelineOf(createLutStep('a')), new Map()),
    ).toThrow(RangeError)
  })
})
