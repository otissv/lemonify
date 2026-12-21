// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { sourceCaptionCommand } from './source.ts'

describe('source caption (AI tools decision 89)', () => {
  it("reads the source's caption when given only its id", () => {
    expect(sourceCaptionCommand.parse(['src-1'])).toMatchObject({
      kind: 'run',
      options: { id: 'src-1' },
    })
  })

  it('writes the caption given as one quoted argument', () => {
    expect(
      sourceCaptionCommand.parse(['src-1', 'The Golden Gate in fog.']),
    ).toMatchObject({
      kind: 'run',
      options: { id: 'src-1', text: 'The Golden Gate in fog.' },
    })
  })

  it('refuses a caption over 500 characters, or a caption in several arguments', () => {
    expect(() =>
      sourceCaptionCommand.parse(['src-1', 'x'.repeat(501)]),
    ).toThrow()
    expect(() =>
      sourceCaptionCommand.parse(['src-1', 'two', 'words']),
    ).toThrow()
  })
})
