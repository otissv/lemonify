/**
 * GPT-2's spelling of bytes as characters, which byte-level BPE tokenizers
 * (GPT-2, CLIP, BART, Florence-2) write their tokens in: printable bytes are
 * their own character, every other byte the next character above 255.
 */
const BYTES = 256
const PRINTABLE: ReadonlyArray<readonly [number, number]> = [
  [0x21, 0x7e],
  [0xa1, 0xac],
  [0xae, 0xff],
]

/** The character each byte is spelt as, indexed by the byte. */
export function characterOfByte(): ReadonlyArray<string> {
  const printable = new Set<number>()
  for (const [from, to] of PRINTABLE)
    for (let byte = from; byte <= to; byte += 1) printable.add(byte)
  const characters: string[] = []
  let shifted = 0
  for (let byte = 0; byte < BYTES; byte += 1) {
    if (printable.has(byte)) {
      characters.push(String.fromCodePoint(byte))
      continue
    }
    characters.push(String.fromCodePoint(BYTES + shifted))
    shifted += 1
  }
  return characters
}

/** The byte each character spells. */
export function byteOfCharacter(): Map<string, number> {
  const bytes = new Map<string, number>()
  for (const [byte, character] of characterOfByte().entries())
    bytes.set(character, byte)
  return bytes
}
