// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { documentStepGenerativeFillCommand } from './document-step-generative-fill.ts'

describe('document step generative-fill (AI tools decision 104)', () => {
  it('takes the area, the prompt, a seed and the model, as the website does', () => {
    const parsed = documentStepGenerativeFillCommand.parse([
      'doc-1',
      'layer-1',
      '--rect',
      '1,2,3,4',
      '--rect',
      '5,6,7,8',
      '--area',
      'area.png',
      '--prompt',
      'a wooden bench',
      '--seed',
      '42',
      '--model',
      'kandinsky-2-2',
    ])
    if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
    expect(parsed.options).toMatchObject({
      documentId: 'doc-1',
      layerId: 'layer-1',
      rect: ['1,2,3,4', '5,6,7,8'],
      area: 'area.png',
      prompt: 'a wooden bench',
      seed: 42,
      model: 'kandinsky-2-2',
    })
  })

  it('picks a new seed when none is given, as "Try again" does', () => {
    const parsed = documentStepGenerativeFillCommand.parse([
      'doc-1',
      'layer-1',
      '--rect',
      '1,2,3,4',
      '--prompt',
      'a bench',
    ])
    if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
    expect(parsed.options.seed).toBeUndefined()
  })

  it('refuses a missing prompt and a seed that is not a whole number from 0 to 2³² − 1', () => {
    for (const args of [
      ['doc-1', 'layer-1', '--rect', '1,2,3,4'],
      ['doc-1', 'layer-1', '--prompt', 'a', '--seed', '-1'],
      ['doc-1', 'layer-1', '--prompt', 'a', '--seed', '1.5'],
      ['doc-1', 'layer-1', '--prompt', 'a', '--seed', '4294967296'],
      ['doc-1', 'layer-1', '--prompt', 'a', '--seed', 'x'],
    ])
      expect(
        () => documentStepGenerativeFillCommand.parse(args),
        args.join(' '),
      ).toThrow()
  })
})
