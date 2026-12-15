import { z } from 'zod'

import { characterOfByte } from './byte-level-characters.ts'

/**
 * CLIP's byte-pair tokenizer, read from its `vocab.json` and `merges.txt`,
 * which generative fill's prior reads the prompt with (AI tools decision
 * 100). It does what the Hugging Face tokenizers library does with CLIP's
 * settings: the text is joined into composed characters (NFC), runs of white
 * space become one space, and it is lowercased; it is split into runs of
 * letters, single digits, runs of other characters and the endings 's, 't,
 * 're, 've, 'm, 'll and 'd; each piece is spelt in GPT-2's byte characters
 * and merged by rank, its last character marked as the end of a word. The
 * ids go between the start and end tokens, cut to leave room for the end
 * token and padded with it. No Node APIs, and the merges are ranked once.
 */

/** The tokenizer files are not CLIP's, or ask for something this reader does not do. */
export class UnsupportedClipTokenizerError extends Error {
  constructor(detail: string, options?: ErrorOptions) {
    super(`The CLIP tokenizer is not supported: ${detail}`, options)
    this.name = 'UnsupportedClipTokenizerError'
  }
}

const START_TOKEN = '<|startoftext|>'
const END_TOKEN = '<|endoftext|>'
const END_OF_WORD = '</w>'
/** The start and end tokens around the text. */
const SPECIAL_COUNT = 2
const PIECES =
  /<\|startoftext\|>|<\|endoftext\|>|'s|'t|'re|'ve|'m|'ll|'d|\p{L}+|\p{N}|[^\s\p{L}\p{N}]+/gu
const WHITE_SPACE = /\s+/gu

const vocabSchema = z.record(z.string(), z.number().int().nonnegative())

/** The ids of a prompt and which of them are text rather than padding. */
export interface ClipTokens {
  ids: Int32Array
  /** 1 for the start token, the text and the end token, 0 for the padding. */
  mask: Uint8Array
}

function readVocab(vocabJson: string): Record<string, number> {
  let json: unknown
  try {
    json = JSON.parse(vocabJson)
  } catch (error) {
    throw new UnsupportedClipTokenizerError('the vocabulary is not JSON.', {
      cause: error,
    })
  }
  const parsed = vocabSchema.safeParse(json)
  if (!parsed.success)
    throw new UnsupportedClipTokenizerError(
      'the vocabulary is not a map of tokens to ids.',
      { cause: parsed.error },
    )
  return parsed.data
}

function rankMerges(merges: string): Map<string, number> {
  const ranks = new Map<string, number>()
  const lines = merges.split('\n')
  for (const line of lines.slice(1)) {
    if (line === '') continue
    const parts = line.split(' ')
    if (parts.length !== 2 || parts[0] === '' || parts[1] === '')
      throw new UnsupportedClipTokenizerError(
        `the merge "${line}" is not two tokens.`,
      )
    if (!ranks.has(line)) ranks.set(line, ranks.size)
  }
  return ranks
}

function idOf(vocab: Record<string, number>, token: string): number {
  const id = vocab[token]
  if (id === undefined)
    throw new UnsupportedClipTokenizerError(`there is no ${token} token.`)
  return id
}

export class ClipTokenizer {
  /** How many ids `encode` gives. */
  readonly length: number
  readonly #vocab: Record<string, number>
  readonly #ranks: Map<string, number>
  readonly #startId: number
  readonly #endId: number
  readonly #byteCharacters = characterOfByte()
  readonly #encoder = new TextEncoder()
  /** Each word's ids, once merged. */
  readonly #words = new Map<string, number[]>()

  private constructor(
    vocab: Record<string, number>,
    merges: string,
    length: number,
  ) {
    if (!Number.isInteger(length) || length <= SPECIAL_COUNT)
      throw new UnsupportedClipTokenizerError(
        `a length of ${length} leaves no room for text.`,
      )
    this.length = length
    this.#vocab = vocab
    this.#ranks = rankMerges(merges)
    this.#startId = idOf(vocab, START_TOKEN)
    this.#endId = idOf(vocab, END_TOKEN)
  }

  /** Reads the text of `vocab.json` and `merges.txt`; throws `UnsupportedClipTokenizerError` for files that are not CLIP's. */
  static fromFiles(
    vocabJson: string,
    merges: string,
    length: number,
  ): ClipTokenizer {
    return new ClipTokenizer(readVocab(vocabJson), merges, length)
  }

  encode(text: string): ClipTokens {
    const room = this.length - SPECIAL_COUNT
    const textIds = this.#textIds(text).slice(0, room)
    const ids = new Int32Array(this.length).fill(this.#endId)
    ids[0] = this.#startId
    ids.set(textIds, 1)
    const mask = new Uint8Array(this.length)
    mask.fill(1, 0, textIds.length + SPECIAL_COUNT)
    return { ids, mask }
  }

  #textIds(text: string): number[] {
    const normalised = text
      .normalize('NFC')
      .replace(WHITE_SPACE, ' ')
      .toLowerCase()
    const ids: number[] = []
    for (const [piece] of normalised.matchAll(PIECES)) {
      if (piece === START_TOKEN || piece === END_TOKEN) {
        ids.push(idOf(this.#vocab, piece))
        continue
      }
      ids.push(...this.#wordIds(this.#spelt(piece)))
    }
    return ids
  }

  #spelt(piece: string): string {
    let spelt = ''
    for (const byte of this.#encoder.encode(piece))
      spelt += this.#byteCharacters[byte] ?? ''
    return spelt
  }

  #wordIds(word: string): number[] {
    const kept = this.#words.get(word)
    if (kept !== undefined) return kept
    const ids: number[] = []
    for (const symbol of this.#merged(word))
      ids.push(this.#vocab[symbol] ?? this.#endId)
    this.#words.set(word, ids)
    return ids
  }

  /** The word's characters, the last marked as the word's end, merged by the lowest ranked pair until none is left. */
  #merged(word: string): string[] {
    const symbols = [...word]
    const last = symbols.length - 1
    symbols[last] = `${symbols[last] ?? ''}${END_OF_WORD}`
    for (;;) {
      let best: { at: number; rank: number } | undefined
      for (let at = 0; at < symbols.length - 1; at += 1) {
        const rank = this.#ranks.get(`${symbols[at]} ${symbols[at + 1]}`)
        if (rank !== undefined && (best === undefined || rank < best.rank))
          best = { at, rank }
      }
      if (best === undefined) return symbols
      const left = symbols[best.at] ?? ''
      const right = symbols[best.at + 1] ?? ''
      symbols.splice(best.at, 2, left + right)
    }
  }
}
