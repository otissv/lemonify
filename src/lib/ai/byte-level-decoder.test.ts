import { describe, expect, it } from 'vitest'

import {
  ByteLevelDecoder,
  UnsupportedTokenizerError,
} from './byte-level-decoder'

/** GPT-2's byte-level spelling: a space is Ġ, a newline Ċ, and other bytes their own character or one above 255. */
function tokenizerJson(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    version: '1.0',
    added_tokens: [
      { id: 0, content: '<s>', special: true },
      { id: 2, content: '</s>', special: true },
      { id: 9, content: '<od>', special: true },
      { id: 10, content: '<note>', special: false },
    ],
    decoder: { type: 'ByteLevel' },
    model: {
      type: 'BPE',
      vocab: {
        '<s>': 0,
        '</s>': 2,
        A: 3,
        Ġtiger: 4,
        Ġwalks: 5,
        '.': 6,
        'Ã©': 7,
        Ċ: 8,
      },
      merges: [],
    },
    ...overrides,
  }
}

describe('ByteLevelDecoder', () => {
  it('turns ids back into text, a leading Ġ being a space', () => {
    const decoder = ByteLevelDecoder.fromJson(tokenizerJson())
    expect(decoder.decode([3, 4, 5, 6])).toBe('A tiger walks.')
  })

  it('leaves out special tokens and keeps other added tokens as they are written', () => {
    const decoder = ByteLevelDecoder.fromJson(tokenizerJson())
    expect(decoder.decode([0, 3, 9, 10, 4, 2])).toBe('A<note> tiger')
  })

  it('reads characters spelt over several bytes, and bytes outside printable ASCII', () => {
    const decoder = ByteLevelDecoder.fromJson(tokenizerJson())
    expect(decoder.decode([3, 7, 8])).toBe('Aé\n')
  })

  it('refuses an id the tokenizer does not have', () => {
    const decoder = ByteLevelDecoder.fromJson(tokenizerJson())
    expect(() => decoder.decode([3, 99])).toThrow(RangeError)
  })

  it('refuses a tokenizer that is not byte-level BPE', () => {
    expect(() =>
      ByteLevelDecoder.fromJson(
        tokenizerJson({ decoder: { type: 'Metaspace' } }),
      ),
    ).toThrow(UnsupportedTokenizerError)
    expect(() => ByteLevelDecoder.fromJson({ model: {} })).toThrow(
      UnsupportedTokenizerError,
    )
  })
})
