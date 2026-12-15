/**
 * The two schedulers Kandinsky 2.2 steps with, as diffusers works them out
 * with the settings in Kandinsky 2.2's repositories (AI tools decision 100):
 * the prior's UnCLIP scheduler, which predicts the picture embedding itself,
 * and the decoder's DDPM scheduler, which predicts the noise. Each step takes
 * the noise it adds from the caller, so a seed gives the same fill every time.
 * The arithmetic is rounded to float32 at each operation, as diffusers' float32
 * tensors are, since near timestep 0 the rounding shows in the result. No Node
 * APIs.
 */

const f32 = Math.fround

const TRAINING_STEPS = 1000
/** The prior's cosine schedule's offset, as in "Improved DDPM". */
const COSINE_OFFSET = 0.008
const MAX_BETA = 0.999
/** The UnCLIP prior predicts the embedding, which is clipped to this either side of 0. */
const UNCLIP_CLIP_RANGE = 10
const DDPM_BETA_START = 0.00085
const DDPM_BETA_END = 0.012
/** DDPM's timesteps are the evenly spaced ones moved up by this. */
const DDPM_STEPS_OFFSET = 1
const MIN_VARIANCE = 1e-20

function checkedSteps(steps: number): number {
  if (!Number.isInteger(steps) || steps < 2 || steps > TRAINING_STEPS)
    throw new RangeError(
      `A scheduler takes 2 to ${TRAINING_STEPS} steps, not ${steps}.`,
    )
  return steps
}

function cumulativeProducts(alphas: Float32Array): Float32Array {
  const products = new Float32Array(alphas.length)
  let product = 1
  for (const [index, alpha] of alphas.entries()) {
    product = f32(product * alpha)
    products[index] = product
  }
  return products
}

/** Rounds as numpy does, a half to the even neighbour. */
function roundHalfEven(value: number): number {
  const floor = Math.floor(value)
  const fraction = value - floor
  if (fraction !== 0.5) return Math.round(value)
  return floor % 2 === 0 ? floor : floor + 1
}

function sameLengths(...arrays: ReadonlyArray<Float32Array>): number {
  const [first] = arrays
  const length = first?.length ?? 0
  for (const array of arrays)
    if (array.length !== length)
      throw new RangeError(
        'The scheduler was given arrays of different lengths.',
      )
  return length
}

function cosineBetas(): Float32Array {
  const alphaBar = (t: number): number =>
    Math.cos(((t + COSINE_OFFSET) / (1 + COSINE_OFFSET)) * (Math.PI / 2)) ** 2
  const betas = new Float32Array(TRAINING_STEPS)
  for (let step = 0; step < TRAINING_STEPS; step += 1)
    betas[step] = Math.min(
      1 -
        alphaBar((step + 1) / TRAINING_STEPS) / alphaBar(step / TRAINING_STEPS),
      MAX_BETA,
    )
  return betas
}

function linearBetas(): Float32Array {
  const betas = new Float32Array(TRAINING_STEPS)
  for (let step = 0; step < TRAINING_STEPS; step += 1)
    betas[step] =
      DDPM_BETA_START +
      ((DDPM_BETA_END - DDPM_BETA_START) * step) / (TRAINING_STEPS - 1)
  return betas
}

function oneMinus(values: Float32Array): Float32Array {
  return values.map((value) => 1 - value)
}

/**
 * The prior's scheduler: diffusers' `UnCLIPScheduler` with a cosine schedule,
 * the embedding predicted directly and clipped to ±10, and the variance
 * `fixed_small_log`. Its timesteps run from 999 to 0 evenly.
 */
export class UnclipScheduler {
  readonly timesteps: Int32Array
  readonly initNoiseSigma = 1
  readonly #betas = cosineBetas()
  readonly #alphas = oneMinus(this.#betas)
  readonly #alphasCumprod = cumulativeProducts(this.#alphas)

  constructor(steps: number) {
    const count = checkedSteps(steps)
    const ratio = (TRAINING_STEPS - 1) / (count - 1)
    this.timesteps = new Int32Array(count)
    for (let index = 0; index < count; index += 1)
      this.timesteps[count - 1 - index] = roundHalfEven(index * ratio)
  }

  /** The sample at `previous` (the step after `t`; `t - 1` when not given) from the predicted embedding; `noise` is added only above timestep 0. */
  step(
    predicted: Float32Array,
    t: number,
    sample: Float32Array,
    previous: number | undefined,
    noise: Float32Array,
  ): Float32Array {
    const length = sameLengths(predicted, sample, noise)
    const before = previous ?? t - 1
    const alphaProduct = this.#cumprod(t)
    const alphaProductBefore = this.#cumprod(before)
    const betaProduct = f32(1 - alphaProduct)
    const betaProductBefore = f32(1 - alphaProductBefore)
    const beta =
      before === t - 1
        ? (this.#betas[t] ?? 0)
        : f32(1 - f32(alphaProduct / alphaProductBefore))
    const alpha = f32(1 - beta)
    const originalCoefficient = f32(
      f32(f32(Math.sqrt(alphaProductBefore)) * beta) / betaProduct,
    )
    const sampleCoefficient = f32(
      f32(f32(Math.sqrt(alpha)) * betaProductBefore) / betaProduct,
    )
    const variance = f32(f32(betaProductBefore / betaProduct) * beta)
    const deviation =
      t > 0
        ? f32(Math.exp(0.5 * f32(Math.log(Math.max(variance, MIN_VARIANCE)))))
        : 0
    const result = new Float32Array(length)
    for (let index = 0; index < length; index += 1) {
      const original = Math.min(
        Math.max(predicted[index] ?? 0, -UNCLIP_CLIP_RANGE),
        UNCLIP_CLIP_RANGE,
      )
      result[index] =
        originalCoefficient * original +
        sampleCoefficient * (sample[index] ?? 0) +
        deviation * (noise[index] ?? 0)
    }
    return result
  }

  #cumprod(t: number): number {
    return t >= 0 ? (this.#alphasCumprod[t] ?? 1) : 1
  }
}

/**
 * The decoder's scheduler: diffusers' `DDPMScheduler` with a linear schedule
 * from 0.00085 to 0.012, the noise predicted, and the variance
 * `fixed_small`. Its timesteps are evenly spaced from the top, "leading",
 * moved up by 1.
 */
export class DdpmScheduler {
  readonly timesteps: Int32Array
  readonly initNoiseSigma = 1
  readonly #alphasCumprod = cumulativeProducts(oneMinus(linearBetas()))
  readonly #stride: number

  constructor(steps: number) {
    const count = checkedSteps(steps)
    this.#stride = Math.floor(TRAINING_STEPS / count)
    this.timesteps = new Int32Array(count)
    for (let index = 0; index < count; index += 1)
      this.timesteps[count - 1 - index] =
        index * this.#stride + DDPM_STEPS_OFFSET
  }

  /** The sample one step before `t` from the predicted noise; `noise` is added only above timestep 0. */
  step(
    predictedNoise: Float32Array,
    t: number,
    sample: Float32Array,
    noise: Float32Array,
  ): Float32Array {
    const length = sameLengths(predictedNoise, sample, noise)
    const alphaProduct = this.#cumprod(t)
    const alphaProductBefore = this.#cumprod(t - this.#stride)
    const betaProduct = f32(1 - alphaProduct)
    const betaProductBefore = f32(1 - alphaProductBefore)
    const alpha = f32(alphaProduct / alphaProductBefore)
    const beta = f32(1 - alpha)
    const originalCoefficient = f32(
      f32(f32(Math.sqrt(alphaProductBefore)) * beta) / betaProduct,
    )
    const sampleCoefficient = f32(
      f32(f32(Math.sqrt(alpha)) * betaProductBefore) / betaProduct,
    )
    const variance = f32(f32(betaProductBefore / betaProduct) * beta)
    const deviation =
      t > 0 ? f32(Math.sqrt(Math.max(variance, MIN_VARIANCE))) : 0
    const rootAlpha = f32(Math.sqrt(alphaProduct))
    const rootBeta = f32(Math.sqrt(betaProduct))
    const result = new Float32Array(length)
    for (let index = 0; index < length; index += 1) {
      const current = sample[index] ?? 0
      const original =
        (current - rootBeta * (predictedNoise[index] ?? 0)) / rootAlpha
      result[index] =
        originalCoefficient * original +
        sampleCoefficient * current +
        deviation * (noise[index] ?? 0)
    }
    return result
  }

  /** The picture's latents noised to timestep `t`. */
  addNoise(
    original: Float32Array,
    noise: Float32Array,
    t: number,
  ): Float32Array {
    const length = sameLengths(original, noise)
    const alphaProduct = this.#cumprod(t)
    const signal = f32(Math.sqrt(alphaProduct))
    const spread = f32(Math.sqrt(f32(1 - alphaProduct)))
    const result = new Float32Array(length)
    for (let index = 0; index < length; index += 1)
      result[index] =
        signal * (original[index] ?? 0) + spread * (noise[index] ?? 0)
    return result
  }

  #cumprod(t: number): number {
    return t >= 0 ? (this.#alphasCumprod[t] ?? 1) : 1
  }
}
