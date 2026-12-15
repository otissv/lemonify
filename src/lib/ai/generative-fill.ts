/**
 * The arithmetic around Kandinsky 2.2's graphs for generative fill (AI tools
 * decisions 100 to 104), as diffusers' inpainting pipeline does it: seeded
 * noise, the painted area in MoVQ's latent space, classifier-free guidance,
 * and keeping the picture outside the area. No Node APIs.
 */

/** The largest seed: seeds are whole numbers from 0 to 2³² − 1. */
export const MAX_SEED = 2 ** 32 - 1
const UINT32 = 2 ** 32
const GOLDEN_GAMMA = 0x9e3779b9
const STATE_WORDS = 4

function checkedSeed(seed: number): number {
  if (!Number.isInteger(seed) || seed < 0 || seed > MAX_SEED)
    throw new RangeError(
      `A seed is a whole number from 0 to ${MAX_SEED}, not ${seed}.`,
    )
  return seed
}

/** splitmix32, which spreads one seed over the generator's state. */
function spread(seed: number): Uint32Array {
  const state = new Uint32Array(STATE_WORDS)
  let value = seed >>> 0
  for (let word = 0; word < STATE_WORDS; word += 1) {
    value = (value + GOLDEN_GAMMA) >>> 0
    let mixed = value
    mixed = Math.imul(mixed ^ (mixed >>> 16), 0x21f0aaad)
    mixed = Math.imul(mixed ^ (mixed >>> 15), 0x735a2d97)
    state[word] = (mixed ^ (mixed >>> 15)) >>> 0
  }
  return state
}

function rotate(value: number, by: number): number {
  return ((value << by) | (value >>> (32 - by))) >>> 0
}

/**
 * Normally distributed numbers from a seed (xoshiro128** and the Box-Muller
 * transform), so a fill with the same seed, prompt and picture comes out the
 * same; "Try again" picks another seed.
 */
export class GaussianNoise {
  readonly #state: Uint32Array
  #spare: number | undefined

  constructor(seed: number) {
    this.#state = spread(checkedSeed(seed))
  }

  /** The next `count` numbers. */
  next(count: number): Float32Array {
    const values = new Float32Array(count)
    for (let index = 0; index < count; index += 1)
      values[index] = this.#normal()
    return values
  }

  #normal(): number {
    const spare = this.#spare
    if (spare !== undefined) {
      this.#spare = undefined
      return spare
    }
    const radius = Math.sqrt(-2 * Math.log(this.#uniform()))
    const angle = 2 * Math.PI * this.#uniform()
    this.#spare = radius * Math.sin(angle)
    return radius * Math.cos(angle)
  }

  /** A number in (0, 1], never 0, so its logarithm is finite. */
  #uniform(): number {
    return (this.#word() + 1) / UINT32
  }

  #word(): number {
    const state = this.#state
    const [a = 0, b = 0, c = 0, d = 0] = state
    const result = Math.imul(rotate(Math.imul(b, 5) >>> 0, 7), 9) >>> 0
    const shifted = (b << 9) >>> 0
    const nextC = (c ^ a) >>> 0
    const nextD = (d ^ b) >>> 0
    state[1] = (b ^ nextC) >>> 0
    state[0] = (a ^ nextD) >>> 0
    state[2] = (nextC ^ shifted) >>> 0
    state[3] = rotate(nextD, 11)
    return result
  }
}

/**
 * Where the picture is kept, in MoVQ's latent space: the area (1 where it is
 * painted) is scaled down by nearest pixel, and every latent pixel next to a
 * painted one is filled too, so the fill blends in. 1 is kept, 0 is filled.
 */
export function latentKeep(
  mask: Float32Array,
  size: number,
  side: number,
): Float32Array {
  if (mask.length !== size * size)
    throw new RangeError('The area is not the square it is said to be.')
  if (side <= 0 || size % side !== 0)
    throw new RangeError('The latent side does not divide the square.')
  const scale = size / side
  const painted = new Uint8Array(side * side)
  for (let y = 0; y < side; y += 1)
    for (let x = 0; x < side; x += 1)
      painted[y * side + x] =
        (mask[y * scale * size + x * scale] ?? 0) > 0 ? 1 : 0
  const keep = new Float32Array(side * side)
  for (let y = 0; y < side; y += 1)
    for (let x = 0; x < side; x += 1)
      keep[y * side + x] = nearPainted(painted, side, x, y) ? 0 : 1
  return keep
}

function nearPainted(
  painted: Uint8Array,
  side: number,
  x: number,
  y: number,
): boolean {
  for (let dy = -1; dy <= 1; dy += 1)
    for (let dx = -1; dx <= 1; dx += 1) {
      const column = x + dx
      const row = y + dy
      if (column < 0 || row < 0 || column >= side || row >= side) continue
      if (painted[row * side + column] === 1) return true
    }
  return false
}

/** The prior's guided prediction from its batch of two, the prompt's first and the empty prompt's second. */
export function guidedPrior(
  predicted: Float32Array,
  length: number,
  guidance: number,
): Float32Array {
  if (predicted.length !== 2 * length)
    throw new RangeError("The prior's prediction is not two embeddings.")
  const guided = new Float32Array(length)
  for (let index = 0; index < length; index += 1) {
    const prompt = predicted[index] ?? 0
    const empty = predicted[length + index] ?? 0
    guided[index] = empty + guidance * (prompt - empty)
  }
  return guided
}

/** The UNet's guided noise from its batch of two, the picture embedding's first and the blank picture's second: the first `channels` of each, as the decoder's scheduler learns no variance. */
export function guidedNoise(
  output: Float32Array,
  guidance: number,
  side: number,
  channels: number,
): Float32Array {
  const plane = side * side
  const outputChannels = output.length / (2 * plane)
  if (!Number.isInteger(outputChannels) || outputChannels < channels)
    throw new RangeError("The UNet's output is not two sets of channels.")
  const half = outputChannels * plane
  const guided = new Float32Array(channels * plane)
  for (let index = 0; index < guided.length; index += 1) {
    const prompt = output[index] ?? 0
    const blank = output[half + index] ?? 0
    guided[index] = blank + guidance * (prompt - blank)
  }
  return guided
}

/** In each channel, `kept` where the picture is kept and `generated` where it is filled. */
export function blendKept(
  keep: Float32Array,
  kept: Float32Array,
  generated: Float32Array,
): Float32Array {
  const plane = keep.length
  if (
    kept.length !== generated.length ||
    plane === 0 ||
    kept.length % plane !== 0
  )
    throw new RangeError('The latents are not whole channels of the area.')
  const blended = new Float32Array(kept.length)
  for (let index = 0; index < kept.length; index += 1) {
    const weight = keep[index % plane] ?? 0
    blended[index] =
      weight * (kept[index] ?? 0) + (1 - weight) * (generated[index] ?? 0)
  }
  return blended
}

/** Pixels in 0 to 1 as MoVQ takes them, −1 to 1. */
export function modelPixels(pixels: Float32Array): Float32Array {
  return pixels.map((value) => value * 2 - 1)
}

/** MoVQ's pixels, −1 to 1, back in 0 to 1, clipped. */
export function picturePixels(pixels: Float32Array): Float32Array {
  return pixels.map((value) => Math.min(Math.max((value + 1) / 2, 0), 1))
}
