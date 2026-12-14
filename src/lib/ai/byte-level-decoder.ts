import { z } from 'zod'

/** The tokenizer file is not a byte-level BPE tokenizer this reader can decode. */
export class UnsupportedTokenizerError extends Error {
  constructor(detail: string, options?: ErrorOptions) {
    super(`The tokenizer is not supported: ${detail}`, options)
    this.name = 'UnsupportedTokenizerError'
  }
}

const tokenizerSchema = z.object({
  added_tokens: z.array(
    z.object({
      id: z.number().int().nonnegative(),
      content: z.string(),
      special: z.boolean(),
    }),
  ),
  decoder: z.object({ type: z.literal('ByteLevel') }),
  model: z.object({
    type: z.literal('BPE'),
    vocab: z.record(z.string(), z.number().int().nonnegative()),
  }),
})

const BYTES = 256
const PRINTABLE: ReadonlyArray<readonly [number, number]> = [
  [0x21, 0x7e],
  [0xa1, 0xac],
  [0xae, 0xff],
]

/**
 * GPT-2's spelling of bytes as characters, reversed: printable bytes are their
 * own character, every other byte the next character above 255.
 */
function byteOfCharacter(): Map<string, number> {
  const printable = new Set<number>()
  for (const [from, to] of PRINTABLE)
    for (let byte = from; byte <= to; byte += 1) printable.add(byte)
  const bytes = new Map<string, number>()
  let shifted = 0
  for (let byte = 0; byte < BYTES; byte += 1) {
    if (printable.has(byte)) {
      bytes.set(String.fromCodePoint(byte), byte)
      continue
    }
    bytes.set(String.fromCodePoint(BYTES + shifted), byte)
    shifted += 1
  }
  return bytes
}

/** A token's text or bytes, or nothing for a special token. */
type Piece =
  | { kind: 'bytes'; bytes: Uint8Array }
  | { kind: 'text'; text: string }
  | { kind: 'special' }

/**
 * Decodes the ids of a byte-level BPE tokenizer (GPT-2, BART, Florence-2)
 * from its Hugging Face `tokenizer.json`, as the tokenizers library does
 * with special tokens skipped: each token is spelt in GPT-2's byte
 * characters, so the bytes are read back and the whole read as UTF-8.
 */
export class ByteLevelDecoder {
  readonly #pieces: ReadonlyMap<number, Piece>

  private constructor(pieces: ReadonlyMap<number, Piece>) {
    this.#pieces = pieces
  }

  static fromJson(json: unknown): ByteLevelDecoder {
    const parsed = tokenizerSchema.safeParse(json)
    if (!parsed.success)
      throw new UnsupportedTokenizerError(
        'only byte-level BPE tokenizers can be decoded.',
        { cause: parsed.error },
      )
    const bytesOf = byteOfCharacter()
    const pieces = new Map<number, Piece>()
    for (const [token, id] of Object.entries(parsed.data.model.vocab))
      pieces.set(id, { kind: 'bytes', bytes: spelt(token, bytesOf) })
    for (const { id, content, special } of parsed.data.added_tokens)
      pieces.set(
        id,
        special ? { kind: 'special' } : { kind: 'text', text: content },
      )
    return new ByteLevelDecoder(pieces)
  }

  /** The text of the ids, special tokens left out. */
  decode(ids: ReadonlyArray<number>): string {
    const utf8 = new TextDecoder()
    let text = ''
    let pending: number[] = []
    const flush = (): void => {
      text += utf8.decode(Uint8Array.from(pending))
      pending = []
    }
    for (const id of ids) {
      const piece = this.#pieces.get(id)
      if (piece === undefined)
        throw new RangeError(`The tokenizer has no token ${id}.`)
      if (piece.kind === 'special') continue
      if (piece.kind === 'bytes') {
        pending.push(...piece.bytes)
        continue
      }
      flush()
      text += piece.text
    }
    flush()
    return text
  }
}

function spelt(
  token: string,
  bytesOf: ReadonlyMap<string, number>,
): Uint8Array {
  const bytes: number[] = []
  for (const character of token) {
    const byte = bytesOf.get(character)
    if (byte === undefined)
      throw new UnsupportedTokenizerError(
        `the token ${JSON.stringify(token)} is not spelt in byte characters.`,
      )
    bytes.push(byte)
  }
  return Uint8Array.from(bytes)
}
