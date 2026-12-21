import { z } from 'zod'

/**
 * A byte-pair tokenizer read from a Hugging Face `tokenizer.json`, for the
 * text model of search by meaning (AI tools decision 77). It reads only the
 * settings SigLIP 2's Gemma tokenizer uses, and refuses any other, so a file
 * it would read differently from the library that made it is never used:
 * a text replace as the normaliser, a split that keeps the delimiter with the
 * piece before it, byte-pair merges with UTF-8 byte fallback, special tokens
 * after the text, and padding to a fixed length. No Node APIs, and nothing
 * read twice: the merges are ranked once when the tokenizer is made.
 */

/** The tokenizer file uses a setting this reader does not implement. */
export class UnsupportedTokenizerError extends Error {
  constructor(detail: string) {
    super(`The tokenizer uses settings this reader does not support: ${detail}`)
    this.name = 'UnsupportedTokenizerError'
  }
}

const stringPattern = z.strictObject({ String: z.string().min(1) })

const tokenizerSchema = z.object({
  padding: z.object({
    strategy: z.strictObject({ Fixed: z.number().int().positive() }),
    direction: z.literal('Right'),
    pad_id: z.number().int().nonnegative(),
  }),
  truncation: z.null(),
  added_tokens: z.array(
    z.object({
      id: z.number().int().nonnegative(),
      content: z.string().min(1),
    }),
  ),
  normalizer: z.object({
    type: z.literal('Replace'),
    pattern: stringPattern,
    content: z.string(),
  }),
  pre_tokenizer: z.object({
    type: z.literal('Split'),
    pattern: stringPattern,
    behavior: z.literal('MergedWithPrevious'),
    invert: z.literal(false),
  }),
  post_processor: z.object({
    type: z.literal('TemplateProcessing'),
    single: z
      .tuple([z.object({ Sequence: z.object({ id: z.literal('A') }) })])
      .rest(z.object({ SpecialToken: z.object({ id: z.string().min(1) }) })),
    special_tokens: z.record(
      z.string(),
      z.object({ ids: z.array(z.number().int().nonnegative()) }),
    ),
  }),
  model: z.object({
    type: z.literal('BPE'),
    dropout: z.null(),
    unk_token: z.string().min(1),
    continuing_subword_prefix: z.null(),
    end_of_word_suffix: z.null(),
    fuse_unk: z.boolean(),
    byte_fallback: z.boolean(),
    ignore_merges: z.literal(false),
    vocab: z.record(z.string(), z.number().int().nonnegative()),
    merges: z.array(z.union([z.tuple([z.string(), z.string()]), z.string()])),
  }),
})

type TokenizerJson = z.infer<typeof tokenizerSchema>

/** One piece of a word while it is merged: its token id and text. */
type Symbol = { id: number; text: string }

/** What a merge of two neighbouring tokens makes, and how early it is tried. */
type Merge = { rank: number; id: number }

function pairKey(left: number, right: number): string {
  return `${left} ${right}`
}

function mergePair(merge: string | [string, string]): [string, string] {
  if (typeof merge !== 'string') return merge
  const space = merge.indexOf(' ')
  if (space <= 0) throw new UnsupportedTokenizerError(`the merge "${merge}"`)
  return [merge.slice(0, space), merge.slice(space + 1)]
}

function rankMerges(json: TokenizerJson): Map<string, Merge> {
  const { vocab, merges } = json.model
  const ranked = new Map<string, Merge>()
  for (const [rank, merge] of merges.entries()) {
    const [left, right] = mergePair(merge)
    const leftId = vocab[left]
    const rightId = vocab[right]
    const id = vocab[left + right]
    if (leftId === undefined || rightId === undefined || id === undefined)
      throw new UnsupportedTokenizerError(
        `the merge "${left} ${right}" names a token it does not have`,
      )
    const key = pairKey(leftId, rightId)
    if (!ranked.has(key)) ranked.set(key, { rank, id })
  }
  return ranked
}

function specialIds(json: TokenizerJson): number[] {
  const [, ...specials] = json.post_processor.single
  const ids: number[] = []
  for (const { SpecialToken } of specials) {
    const special = json.post_processor.special_tokens[SpecialToken.id]
    if (special === undefined)
      throw new UnsupportedTokenizerError(
        `the special token "${SpecialToken.id}" has no ids`,
      )
    ids.push(...special.ids)
  }
  return ids
}

function hexByte(byte: number): string {
  return `<0x${byte.toString(16).toUpperCase().padStart(2, '0')}>`
}

export class BpeTokenizer {
  /** How many ids `encode` gives: the fixed padding length. */
  readonly length: number
  readonly #vocab: Readonly<Record<string, number>>
  readonly #merges: Map<string, Merge>
  readonly #added: ReadonlyArray<{ id: number; content: string }>
  readonly #specials: ReadonlyArray<number>
  readonly #unkId: number
  readonly #padId: number
  readonly #json: TokenizerJson

  private constructor(json: TokenizerJson) {
    this.#json = json
    this.length = json.padding.strategy.Fixed
    this.#vocab = json.model.vocab
    this.#merges = rankMerges(json)
    this.#added = [...json.added_tokens].sort(
      (a, b) => b.content.length - a.content.length,
    )
    this.#specials = specialIds(json)
    this.#padId = json.padding.pad_id
    const unkId = json.model.vocab[json.model.unk_token]
    if (unkId === undefined)
      throw new UnsupportedTokenizerError('the unknown token has no id')
    this.#unkId = unkId
    if (this.#specials.length >= this.length)
      throw new UnsupportedTokenizerError(
        'the special tokens fill the whole length',
      )
  }

  /** Reads a parsed `tokenizer.json`; throws `UnsupportedTokenizerError` for settings it does not implement. */
  static fromJson(json: unknown): BpeTokenizer {
    const parsed = tokenizerSchema.safeParse(json)
    if (!parsed.success) {
      const issue = parsed.error.issues[0]
      throw new UnsupportedTokenizerError(
        issue === undefined
          ? 'unreadable'
          : `${issue.path.join('.')}: ${issue.message}`,
      )
    }
    return new BpeTokenizer(parsed.data)
  }

  /** The ids of `text`, cut to leave room for the special tokens after it, then padded to `length`. */
  encode(text: string): Int32Array {
    const room = this.length - this.#specials.length
    const ids = this.#textIds(text).slice(0, room)
    ids.push(...this.#specials)
    const encoded = new Int32Array(this.length).fill(this.#padId)
    encoded.set(ids)
    return encoded
  }

  /** Added tokens are found in the text as written; what lies between them is normalised, split and merged. */
  #textIds(text: string): number[] {
    const ids: number[] = []
    let start = 0
    let index = 0
    while (index < text.length) {
      const added = this.#addedAt(text, index)
      if (added === undefined) {
        index += 1
        continue
      }
      ids.push(...this.#plainIds(text.slice(start, index)), added.id)
      index += added.content.length
      start = index
    }
    ids.push(...this.#plainIds(text.slice(start)))
    return ids
  }

  #addedAt(
    text: string,
    index: number,
  ): { id: number; content: string } | undefined {
    for (const token of this.#added) {
      if (text.startsWith(token.content, index)) return token
    }
    return undefined
  }

  #plainIds(text: string): number[] {
    if (text === '') return []
    const { normalizer, pre_tokenizer } = this.#json
    const normalised = text.replaceAll(
      normalizer.pattern.String,
      normalizer.content,
    )
    const delimiter = pre_tokenizer.pattern.String
    const ids: number[] = []
    let start = 0
    let found = normalised.indexOf(delimiter)
    while (found !== -1) {
      const end = found + delimiter.length
      ids.push(...this.#wordIds(normalised.slice(start, end)))
      start = end
      found = normalised.indexOf(delimiter, start)
    }
    if (start < normalised.length)
      ids.push(...this.#wordIds(normalised.slice(start)))
    return ids
  }

  #wordIds(word: string): number[] {
    const symbols = this.#symbolsOf(word)
    for (;;) {
      let best: { at: number; merge: Merge } | undefined
      for (let at = 0; at < symbols.length - 1; at += 1) {
        const left = symbols[at]
        const right = symbols[at + 1]
        if (left === undefined || right === undefined) continue
        const merge = this.#merges.get(pairKey(left.id, right.id))
        if (
          merge !== undefined &&
          (best === undefined || merge.rank < best.merge.rank)
        )
          best = { at, merge }
      }
      if (best === undefined) break
      const left = symbols[best.at]
      const right = symbols[best.at + 1]
      if (left === undefined || right === undefined) break
      symbols.splice(best.at, 2, {
        id: best.merge.id,
        text: left.text + right.text,
      })
    }
    const ids: number[] = []
    for (const { id } of symbols) ids.push(id)
    return ids
  }

  /** Each character as its token, its UTF-8 byte tokens, or the unknown token (a run of unknowns as one when the file says so). */
  #symbolsOf(word: string): Symbol[] {
    const { byte_fallback: byteFallback, fuse_unk: fuseUnk } = this.#json.model
    const encoder = new TextEncoder()
    const symbols: Symbol[] = []
    for (const character of word) {
      const id = this.#vocab[character]
      if (id !== undefined) {
        symbols.push({ id, text: character })
        continue
      }
      const bytes = byteFallback
        ? this.#byteSymbols(encoder.encode(character))
        : undefined
      if (bytes !== undefined) {
        symbols.push(...bytes)
        continue
      }
      const last = symbols.at(-1)
      if (fuseUnk && last?.id === this.#unkId) continue
      symbols.push({ id: this.#unkId, text: character })
    }
    return symbols
  }

  #byteSymbols(bytes: Uint8Array): Symbol[] | undefined {
    const symbols: Symbol[] = []
    for (const byte of bytes) {
      const text = hexByte(byte)
      const id = this.#vocab[text]
      if (id === undefined) return undefined
      symbols.push({ id, text })
    }
    return symbols
  }
}
