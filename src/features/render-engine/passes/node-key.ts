/** Between parts, a code no UTF-16 text holds, so ['ab', 'c'] and ['a', 'bc'] differ. */
const SEPARATOR = 0x1_0000
const HEX_RADIX = 16
const LANE_DIGITS = 8

/** cyrb128, a 128-bit hash whose four lanes feed each other: takes numbers one at a time and gives their name as 32 hex digits. */
class Cyrb128 {
  #h1 = 1779033703
  #h2 = 3144134277
  #h3 = 1013904242
  #h4 = 2773480762

  take(code: number): void {
    this.#h1 = this.#h2 ^ Math.imul(this.#h1 ^ code, 597399067)
    this.#h2 = this.#h3 ^ Math.imul(this.#h2 ^ code, 2869860233)
    this.#h3 = this.#h4 ^ Math.imul(this.#h3 ^ code, 951274213)
    this.#h4 = this.#h1 ^ Math.imul(this.#h4 ^ code, 2716044179)
  }

  copy(): Cyrb128 {
    const copied = new Cyrb128()
    copied.#h1 = this.#h1
    copied.#h2 = this.#h2
    copied.#h3 = this.#h3
    copied.#h4 = this.#h4
    return copied
  }

  name(): string {
    let h1 = Math.imul(this.#h3 ^ (this.#h1 >>> 18), 597399067)
    let h2 = Math.imul(this.#h4 ^ (this.#h2 >>> 22), 2869860233)
    let h3 = Math.imul(h1 ^ (this.#h3 >>> 17), 951274213)
    let h4 = Math.imul(h2 ^ (this.#h4 >>> 19), 2716044179)
    h1 ^= h2 ^ h3 ^ h4
    h2 ^= h1
    h3 ^= h1
    h4 ^= h1
    let key = ''
    for (const lane of [h1, h2, h3, h4]) {
      key += (lane >>> 0).toString(HEX_RADIX).padStart(LANE_DIGITS, '0')
    }
    return key
  }
}

/**
 * The name of a picture in the render graph, from what makes it: the key of
 * each picture it is drawn from and what is done to them. The same parts
 * always give the same name, and different parts practically never do: it is
 * cyrb128, a 128-bit hash whose four lanes feed each other. A name stands for
 * its picture in the render cache without growing with every step drawn
 * before it.
 */
export function nodeKey(...parts: ReadonlyArray<string>): string {
  const hash = new Cyrb128()
  for (const part of parts) {
    for (let at = 0; at < part.length; at += 1) hash.take(part.charCodeAt(at))
    hash.take(SEPARATOR)
  }
  return hash.name()
}

/**
 * The name of a list of numbers that grows, worked out as numbers are added,
 * so a long list that gains a few numbers is not read again from the start:
 * `name` gives what `numbersKey` gives for all the numbers added so far.
 */
export class NumbersKey {
  readonly #hash = new Cyrb128()
  #count = 0

  add(numbers: Float32Array<ArrayBuffer>): void {
    const bits = new Uint32Array(
      numbers.buffer,
      numbers.byteOffset,
      numbers.length,
    )
    for (let at = 0; at < bits.length; at += 1) this.#hash.take(bits[at] ?? 0)
    this.#count += bits.length
  }

  name(): string {
    const hash = this.#hash.copy()
    hash.take(this.#count)
    return hash.name()
  }
}

/**
 * The name of a list of numbers, for a part of a node's key that is too
 * many numbers to write out, such as the dabs of a stroke: the same numbers
 * in the same order always give the same name, by their bits, and how many
 * there are is part of it.
 */
export function numbersKey(numbers: Float32Array<ArrayBuffer>): string {
  const key = new NumbersKey()
  key.add(numbers)
  return key.name()
}
