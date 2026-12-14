import { describe, expect, it } from 'vitest'

import { BpeTokenizer, UnsupportedTokenizerError } from './bpe-tokenizer'

const LENGTH = 8

function tokenizerJson(
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    version: '1.0',
    truncation: null,
    padding: {
      strategy: { Fixed: LENGTH },
      direction: 'Right',
      pad_to_multiple_of: null,
      pad_id: 0,
      pad_type_id: 0,
      pad_token: '<pad>',
    },
    added_tokens: [
      { id: 0, content: '<pad>', special: true },
      { id: 1, content: '<eos>', special: true },
      { id: 3, content: '<unk>', special: true },
      { id: 14, content: '<mask>', special: false },
    ],
    normalizer: { type: 'Replace', pattern: { String: ' ' }, content: '▁' },
    pre_tokenizer: {
      type: 'Split',
      pattern: { String: ' ' },
      behavior: 'MergedWithPrevious',
      invert: false,
    },
    post_processor: {
      type: 'TemplateProcessing',
      single: [
        { Sequence: { id: 'A', type_id: 0 } },
        { SpecialToken: { id: '<eos>', type_id: 0 } },
      ],
      pair: [],
      special_tokens: { '<eos>': { id: '<eos>', ids: [1], tokens: ['<eos>'] } },
    },
    decoder: null,
    model: {
      type: 'BPE',
      dropout: null,
      unk_token: '<unk>',
      continuing_subword_prefix: null,
      end_of_word_suffix: null,
      fuse_unk: true,
      byte_fallback: true,
      ignore_merges: false,
      vocab: {
        '<pad>': 0,
        '<eos>': 1,
        '<bos>': 2,
        '<unk>': 3,
        '<0xC3>': 4,
        '<0xA9>': 5,
        a: 6,
        b: 7,
        c: 8,
        '▁': 9,
        ab: 10,
        bc: 11,
        abc: 12,
        '▁a': 13,
        '<mask>': 14,
      },
      merges: [
        ['a', 'b'],
        ['ab', 'c'],
        ['b', 'c'],
        ['▁', 'a'],
      ],
    },
    ...overrides,
  }
}

function ids(text: string): number[] {
  return [...BpeTokenizer.fromJson(tokenizerJson()).encode(text)]
}

describe('BpeTokenizer', () => {
  it('merges the pair with the lowest rank first, then ends with the end token and pads', () => {
    expect(ids('abc')).toEqual([12, 1, 0, 0, 0, 0, 0, 0])
  })

  it('merges by rank, not by position', () => {
    expect(ids('bc')).toEqual([11, 1, 0, 0, 0, 0, 0, 0])
    expect(ids('cab')).toEqual([8, 10, 1, 0, 0, 0, 0, 0])
  })

  it('turns spaces into the word mark and merges across it', () => {
    expect(ids('b a')).toEqual([7, 13, 1, 0, 0, 0, 0, 0])
    expect(ids('a bc')).toEqual([6, 9, 11, 1, 0, 0, 0, 0])
  })

  it('spells a character it has no token for as its UTF-8 bytes', () => {
    expect(ids('é')).toEqual([4, 5, 1, 0, 0, 0, 0, 0])
  })

  it('gives one unknown token for a run of characters with neither a token nor byte tokens', () => {
    expect(ids('zz')).toEqual([3, 1, 0, 0, 0, 0, 0, 0])
    expect(ids('zaz')).toEqual([3, 6, 3, 1, 0, 0, 0, 0])
  })

  it('keeps added tokens whole', () => {
    expect(ids('a<mask>b')).toEqual([6, 14, 7, 1, 0, 0, 0, 0])
  })

  it('cuts a long text to leave room for the end token', () => {
    expect(ids('cccccccccc')).toEqual([8, 8, 8, 8, 8, 8, 8, 1])
  })

  it('gives only the end token and padding for no text', () => {
    expect(ids('')).toEqual([1, 0, 0, 0, 0, 0, 0, 0])
  })

  it('reads merges written as one string with a space', () => {
    const json = tokenizerJson()
    const model = json.model as Record<string, unknown>
    const tokenizer = BpeTokenizer.fromJson({
      ...json,
      model: { ...model, merges: ['a b', 'ab c', 'b c', '▁ a'] },
    })
    expect([...tokenizer.encode('abc')].slice(0, 2)).toEqual([12, 1])
  })

  it('refuses a tokenizer it would read differently from the one it was made with', () => {
    const json = tokenizerJson()
    const model = json.model as Record<string, unknown>
    expect(() =>
      BpeTokenizer.fromJson({ ...json, model: { ...model, type: 'Unigram' } }),
    ).toThrow(UnsupportedTokenizerError)
    expect(() =>
      BpeTokenizer.fromJson(tokenizerJson({ padding: null })),
    ).toThrow(UnsupportedTokenizerError)
    expect(() =>
      BpeTokenizer.fromJson(
        tokenizerJson({ normalizer: { type: 'Lowercase' } }),
      ),
    ).toThrow(UnsupportedTokenizerError)
  })

  it('says how many ids it gives', () => {
    expect(BpeTokenizer.fromJson(tokenizerJson()).length).toBe(LENGTH)
  })
})
