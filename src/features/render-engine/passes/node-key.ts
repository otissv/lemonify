/** Between parts, a code no UTF-16 text holds, so ['ab', 'c'] and ['a', 'bc'] differ. */
const SEPARATOR = 0x1_0000

/**
 * The name of a picture in the render graph, from what makes it: the key of
 * each picture it is drawn from and what is done to them. The same parts
 * always give the same name, and different parts practically never do: it is
 * cyrb128, a 128-bit hash whose four lanes feed each other. A name stands for
 * its picture in the render cache without growing with every step drawn
 * before it.
 */
export function nodeKey(...parts: ReadonlyArray<string>): string {
  let h1 = 1779033703
  let h2 = 3144134277
  let h3 = 1013904242
  let h4 = 2773480762
  const take = (code: number): void => {
    h1 = h2 ^ Math.imul(h1 ^ code, 597399067)
    h2 = h3 ^ Math.imul(h2 ^ code, 2869860233)
    h3 = h4 ^ Math.imul(h3 ^ code, 951274213)
    h4 = h1 ^ Math.imul(h4 ^ code, 2716044179)
  }
  for (const part of parts) {
    for (let at = 0; at < part.length; at += 1) take(part.charCodeAt(at))
    take(SEPARATOR)
  }
  h1 = Math.imul(h3 ^ (h1 >>> 18), 597399067)
  h2 = Math.imul(h4 ^ (h2 >>> 22), 2869860233)
  h3 = Math.imul(h1 ^ (h3 >>> 17), 951274213)
  h4 = Math.imul(h2 ^ (h4 >>> 19), 2716044179)
  h1 ^= h2 ^ h3 ^ h4
  h2 ^= h1
  h3 ^= h1
  h4 ^= h1
  let key = ''
  for (const lane of [h1, h2, h3, h4]) {
    key += (lane >>> 0).toString(16).padStart(8, '0')
  }
  return key
}
