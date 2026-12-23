// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { PictureTextState } from '../../../src/features/sources/picture-text.ts'
import { sourceTextCommand, sourceTextScriptCommand } from './source.ts'

describe('source text (AI tools decision 96)', () => {
  it("reads the source's text given its id", () => {
    expect(sourceTextCommand.parse(['src-1'])).toMatchObject({
      kind: 'run',
      options: { id: 'src-1' },
    })
    expect(() => sourceTextCommand.parse([])).toThrow()
  })

  it('prints the lines read, or why there are none', () => {
    expect(
      sourceTextCommand.format({
        sourceId: 's',
        state: PictureTextState.Read,
        text: 'OPEN\nDaily',
      }),
    ).toBe('OPEN\nDaily')
    expect(
      sourceTextCommand.format({
        sourceId: 's',
        state: PictureTextState.None,
        text: null,
      }),
    ).toBe('(no text)')
    expect(
      sourceTextCommand.format({
        sourceId: 's',
        state: PictureTextState.Waiting,
        text: null,
      }),
    ).toBe('(waiting to be read)')
  })
})

describe('source text-script (AI tools decision 93)', () => {
  it('shows the script with no argument and chooses one with it', () => {
    expect(sourceTextScriptCommand.parse([])).toMatchObject({
      kind: 'run',
      options: {},
    })
    expect(sourceTextScriptCommand.parse(['greek'])).toMatchObject({
      kind: 'run',
      options: { script: 'greek' },
    })
  })

  it("marks the person's script among the scripts", () => {
    expect(
      sourceTextScriptCommand.format({
        script: 'greek',
        updatedAt: null,
        scripts: [
          { id: 'latin', name: 'Latin', languages: 'English' },
          { id: 'greek', name: 'Greek', languages: 'Greek' },
        ],
      }),
    ).toBe('  latin  Latin  English\n* greek  Greek  Greek')
  })
})
