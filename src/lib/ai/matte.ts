/**
 * The pixel work around a matting model such as BiRefNet (AI tools decision
 * 5), shared by the server's ONNX engine and the browser's, so both give the
 * same matte from the same picture. A picture is RGBA, row by row; the model
 * takes RGB planes (NCHW) at its own size, scaled to 0-1 and normalised per
 * channel, and gives one plane at that size, which is turned into greys of
 * the picture's size.
 */

const RGBA = 4
const CHANNELS = 3
const BYTE_MAX = 255
const HALF = 0.5

/** What a matting model takes and gives; the catalogue's `input` and `output`. */
export interface MatteModelSpec {
  input: {
    name: string
    width: number
    height: number
    mean: readonly [number, number, number]
    std: readonly [number, number, number]
  }
  output: { name: string; activation: 'sigmoid' | 'none' }
}

type Pixels = Uint8Array | Uint8ClampedArray

/** Where output pixel `index` of `size` samples from in a source of `source` pixels, by pixel centres, as bilinear resizing does. */
function sampleAt(index: number, size: number, source: number): number {
  const position = ((index + HALF) * source) / size - HALF
  return Math.min(Math.max(position, 0), source - 1)
}

/** For each output pixel, the two source pixels it blends and how much of the second. */
export interface Taps {
  low: Int32Array
  high: Int32Array
  weight: Float32Array
}

export function tapsFor(size: number, source: number): Taps {
  const taps: Taps = {
    low: new Int32Array(size),
    high: new Int32Array(size),
    weight: new Float32Array(size),
  }
  for (let index = 0; index < size; index += 1) {
    const at = sampleAt(index, size, source)
    const low = Math.floor(at)
    taps.low[index] = low
    taps.high[index] = Math.min(low + 1, source - 1)
    taps.weight[index] = at - low
  }
  return taps
}

/** The picture's channel `channel` (0-1) at a source pixel, laid on mid grey where it is transparent. */
export function channelAt(pixels: Pixels, at: number, channel: number): number {
  const alpha = (pixels[at + CHANNELS] ?? 0) / BYTE_MAX
  const value = (pixels[at + channel] ?? 0) / BYTE_MAX
  return value * alpha + HALF * (1 - alpha)
}

/** The picture as the model's input tensor: RGB planes at the model's size, normalised. */
export function modelInput(
  pixels: Pixels,
  width: number,
  height: number,
  spec: MatteModelSpec,
): Float32Array {
  const { width: outWidth, height: outHeight, mean, std } = spec.input
  const plane = outWidth * outHeight
  const tensor = new Float32Array(CHANNELS * plane)
  const columns = tapsFor(outWidth, width)
  const rows = tapsFor(outHeight, height)
  for (let y = 0; y < outHeight; y += 1) {
    const top = (rows.low[y] ?? 0) * width
    const bottom = (rows.high[y] ?? 0) * width
    const down = rows.weight[y] ?? 0
    for (let x = 0; x < outWidth; x += 1) {
      const left = columns.low[x] ?? 0
      const right = columns.high[x] ?? 0
      const across = columns.weight[x] ?? 0
      for (let channel = 0; channel < CHANNELS; channel += 1) {
        const upper =
          channelAt(pixels, (top + left) * RGBA, channel) * (1 - across) +
          channelAt(pixels, (top + right) * RGBA, channel) * across
        const lower =
          channelAt(pixels, (bottom + left) * RGBA, channel) * (1 - across) +
          channelAt(pixels, (bottom + right) * RGBA, channel) * across
        const value = upper * (1 - down) + lower * down
        tensor[channel * plane + y * outWidth + x] =
          (value - (mean[channel] ?? 0)) / (std[channel] ?? 1)
      }
    }
  }
  return tensor
}

function activated(
  value: number,
  activation: MatteModelSpec['output']['activation'],
): number {
  const shown = activation === 'sigmoid' ? 1 / (1 + Math.exp(-value)) : value
  return Math.min(Math.max(shown, 0), 1)
}

/**
 * The model's output as greys (0-255) at the picture's size, scaled up or
 * down bilinearly and times the picture's own opacity, so what is
 * transparent is never selected, as Color Range does.
 */
export function matteFromOutput(
  output: Float32Array,
  spec: MatteModelSpec,
  pixels: Pixels,
  width: number,
  height: number,
): Uint8Array<ArrayBuffer> {
  const { width: inWidth, height: inHeight } = spec.input
  const shown = new Float32Array(inWidth * inHeight)
  for (let index = 0; index < shown.length; index += 1)
    shown[index] = activated(output[index] ?? 0, spec.output.activation)
  const greys = new Uint8Array(width * height)
  const columns = tapsFor(width, inWidth)
  const rows = tapsFor(height, inHeight)
  for (let y = 0; y < height; y += 1) {
    const top = (rows.low[y] ?? 0) * inWidth
    const bottom = (rows.high[y] ?? 0) * inWidth
    const down = rows.weight[y] ?? 0
    for (let x = 0; x < width; x += 1) {
      const left = columns.low[x] ?? 0
      const right = columns.high[x] ?? 0
      const across = columns.weight[x] ?? 0
      const upper =
        (shown[top + left] ?? 0) * (1 - across) +
        (shown[top + right] ?? 0) * across
      const lower =
        (shown[bottom + left] ?? 0) * (1 - across) +
        (shown[bottom + right] ?? 0) * across
      const value = upper * (1 - down) + lower * down
      const index = y * width + x
      const alpha = (pixels[index * RGBA + CHANNELS] ?? 0) / BYTE_MAX
      greys[index] = Math.round(value * alpha * BYTE_MAX)
    }
  }
  return greys
}
