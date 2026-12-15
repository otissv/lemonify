import { describe, expect, it } from 'vitest'

import { ClipTokenizer, UnsupportedClipTokenizerError } from './clip-tokenizer'

const START = 0
const END = 1
const LENGTH = 8
const COMBINING_ACUTE = String.fromCodePoint(0x301)

const VOCAB = {
  '<|startoftext|>': START,
  '<|endoftext|>': END,
  a: 2,
  b: 3,
  c: 4,
  'a</w>': 5,
  'c</w>': 6,
  'bc</w>': 7,
  'abc</w>': 8,
  '1</w>': 9,
  '2</w>': 10,
  '!</w>': 11,
  Ã: 12,
  '©</w>': 13,
  'Ã©</w>': 14,
  "'</w>": 15,
  "'s</w>": 16,
  's</w>': 17,
  "'": 18,
}
const MERGES = [
  '#version: 0.2',
  'b c</w>',
  'a bc</w>',
  'Ã ©</w>',
  "' s</w>",
].join('\n')

function tokenizer(length = LENGTH): ClipTokenizer {
  return ClipTokenizer.fromFiles(JSON.stringify(VOCAB), MERGES, length)
}

function padded(ids: number[], length = LENGTH): number[] {
  return [...ids, ...new Array<number>(length - ids.length).fill(END)]
}

function maskOf(count: number, length = LENGTH): number[] {
  const mask = new Array<number>(length).fill(0)
  mask.fill(1, 0, count)
  return mask
}

describe("CLIP's byte-pair tokenizer, as the prior reads a prompt (AI tools decision 100)", () => {
  it('merges each word by the ranked merges, marking its end, between the start and end tokens', () => {
    const { ids, mask } = tokenizer().encode('abc a')
    expect([...ids]).toEqual(padded([START, 8, 5, END]))
    expect([...mask]).toEqual(maskOf(4))
  })

  it('lowercases, joins accents (NFC) and folds runs of white space', () => {
    expect([...tokenizer().encode('  ABC\t\n A ').ids]).toEqual(
      padded([START, 8, 5, END]),
    )
    expect([...tokenizer().encode(`E${COMBINING_ACUTE}`).ids]).toEqual(
      padded([START, 14, END]),
    )
  })

  it('reads each digit alone and punctuation apart from letters', () => {
    expect([...tokenizer().encode('12!').ids]).toEqual(
      padded([START, 9, 10, 11, END]),
    )
  })

  it("keeps 's as one piece", () => {
    expect([...tokenizer().encode("a's").ids]).toEqual(
      padded([START, 5, 16, END]),
    )
  })

  it('spells other characters in their UTF-8 bytes', () => {
    expect([...tokenizer().encode('é').ids]).toEqual(padded([START, 14, END]))
  })

  it('reads a piece it has no token for as the end token', () => {
    expect([...tokenizer().encode('zz').ids]).toEqual(
      padded([START, END, END, END]),
    )
  })

  it('cuts a long prompt to leave room for the end token', () => {
    const { ids, mask } = tokenizer(5).encode('a a a a a a')
    expect([...ids]).toEqual([START, 5, 5, 5, END])
    expect([...mask]).toEqual([1, 1, 1, 1, 1])
  })

  it('gives only the start and end tokens for an empty prompt', () => {
    const { ids, mask } = tokenizer().encode('')
    expect([...ids]).toEqual(padded([START, END]))
    expect([...mask]).toEqual(maskOf(2))
  })

  it('refuses a vocabulary without the start and end tokens, and a length with no room for text', () => {
    expect(() => ClipTokenizer.fromFiles('{"a": 0}', MERGES, LENGTH)).toThrow(
      UnsupportedClipTokenizerError,
    )
    expect(() => ClipTokenizer.fromFiles('[1]', MERGES, LENGTH)).toThrow(
      UnsupportedClipTokenizerError,
    )
    expect(() => tokenizer(2)).toThrow(UnsupportedClipTokenizerError)
  })

  it('refuses a merge line that is not two tokens', () => {
    expect(() =>
      ClipTokenizer.fromFiles(JSON.stringify(VOCAB), '#version: 0.2\nabc', 8),
    ).toThrow(UnsupportedClipTokenizerError)
  })
})
