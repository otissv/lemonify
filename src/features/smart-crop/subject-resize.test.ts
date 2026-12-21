import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { stepProblem } from '@/features/pipeline/step-problems'
import { onnxModelsFor, OnnxRunsOn } from '@/lib/ai/onnx-catalogue'

import {
  SUBJECT_POSITION,
  isSubjectResize,
  subjectModel,
  subjectResizeProblem,
  subjectWork,
  withoutSubject,
} from './subject-resize.ts'

describe('a Subject (AI) resize (AI tools decision 56)', () => {
  it('is a resize whose position is the subject', () => {
    expect(
      isSubjectResize(
        createSharpStep('resize', {
          width: 1,
          height: 1,
          position: SUBJECT_POSITION,
        }),
      ),
    ).toBe(true)
    expect(
      isSubjectResize(
        createSharpStep('resize', {
          width: 1,
          height: 1,
          position: 'attention',
        }),
      ),
    ).toBe(false)
    expect(
      isSubjectResize(
        createSharpStep('extend', { position: SUBJECT_POSITION }),
      ),
    ).toBe(false)
  })

  it('needs a width and a height, since it crops to a shape', () => {
    expect(
      subjectResizeProblem({ width: 10, position: SUBJECT_POSITION }),
    ).toBe('Subject (AI) needs a width and a height.')
    expect(
      subjectResizeProblem({ height: 10, position: SUBJECT_POSITION }),
    ).toBe('Subject (AI) needs a width and a height.')
  })

  it('needs the Cover fit, the only one that crops', () => {
    expect(
      subjectResizeProblem({
        width: 10,
        height: 10,
        fit: 'contain',
        position: SUBJECT_POSITION,
      }),
    ).toBe('Subject (AI) crops, so its fit must be Cover.')
    expect(
      subjectResizeProblem({
        width: 10,
        height: 10,
        fit: 'cover',
        position: SUBJECT_POSITION,
      }),
    ).toBeUndefined()
    expect(
      subjectResizeProblem({
        width: 10,
        height: 10,
        position: SUBJECT_POSITION,
      }),
    ).toBeUndefined()
  })

  it('is drawn by Sharp with the subject left to the matte', () => {
    expect(
      withoutSubject({
        width: 10,
        height: 20,
        position: SUBJECT_POSITION,
        kernel: 'cubic',
      }),
    ).toEqual({
      width: 10,
      height: 20,
      kernel: 'cubic',
    })
  })

  it('runs U²-Net, which runs on the server and in the browser (decisions 55 and 58)', () => {
    expect(subjectModel()).toBe('u2net')
    expect(subjectWork()).toEqual({
      tool: AiToolId.Saliency,
      settings: { model: 'u2net' },
    })
    expect(
      onnxModelsFor(AiToolId.Saliency, OnnxRunsOn.Browser).map(
        ({ name }) => name,
      ),
    ).toEqual(['u2net'])
  })
})

describe('the problems a Subject (AI) resize shows on its row and in the CLI', () => {
  it('has none when it is set up', () => {
    expect(
      stepProblem(
        createSharpStep('resize', {
          width: 10,
          height: 20,
          position: SUBJECT_POSITION,
        }),
      ),
    ).toBeUndefined()
  })

  it('says what is missing', () => {
    expect(
      stepProblem(
        createSharpStep('resize', { width: 10, position: SUBJECT_POSITION }),
      ),
    ).toBe('position: Subject (AI) needs a width and a height.')
    expect(
      stepProblem(
        createSharpStep('resize', {
          width: 10,
          height: 20,
          fit: 'fill',
          position: SUBJECT_POSITION,
        }),
      ),
    ).toBe('position: Subject (AI) crops, so its fit must be Cover.')
  })

  it('still checks its other options as Sharp does', () => {
    expect(
      stepProblem(
        createSharpStep('resize', {
          width: -1,
          height: 20,
          position: SUBJECT_POSITION,
        }),
      ),
    ).toMatch(/^width: /)
  })
})
