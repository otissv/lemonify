/**
 * The pixel work around Colourise's model (AI tools decision 62), shared by
 * the server and the browser so both give the same picture. DDColor takes a
 * fixed square of grey RGB made from the picture's lightness and gives the
 * colour of that square as CIE Lab a and b. The colour is scaled to the
 * picture's size and joined with the picture's own lightness at full size,
 * so its sharpness is the picture's own. Lab follows OpenCV's float
 * conversion, which DDColor was trained with: sRGB gamma, D65 white, L from
 * 0 to 100. The picture keeps its own transparency.
 */

const RGBA = 4
const RGB = 3
const AB = 2
const MAX = 255

const WHITE_X = 0.950456
const WHITE_Z = 1.088754
const EPSILON = 0.008856
const KAPPA = 903.3
const LINEAR_SLOPE = 7.787
const OFFSET = 16 / 116
const DARK_L = 8
const DARK_F = 0.206893

function toLinear(value: number): number {
  return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4
}

function toGamma(value: number): number {
  return value <= 0.0031308
    ? 12.92 * value
    : 1.055 * Math.max(0, value) ** (1 / 2.4) - 0.055
}

function labF(value: number): number {
  return value > EPSILON ? Math.cbrt(value) : LINEAR_SLOPE * value + OFFSET
}

function labFInverse(value: number): number {
  return value > DARK_F ? value ** 3 : (value - OFFSET) / LINEAR_SLOPE
}

/** An sRGB colour, each channel 0 to 1, as CIE Lab: L 0 to 100, a and b about -128 to 127. */
export function srgbToLab(
  red: number,
  green: number,
  blue: number,
): [number, number, number] {
  const r = toLinear(red)
  const g = toLinear(green)
  const b = toLinear(blue)
  const x = (0.412453 * r + 0.35758 * g + 0.180423 * b) / WHITE_X
  const y = 0.212671 * r + 0.71516 * g + 0.072169 * b
  const z = (0.019334 * r + 0.119193 * g + 0.950227 * b) / WHITE_Z
  const fy = labF(y)
  const lightness = y > EPSILON ? 116 * fy - 16 : KAPPA * y
  return [lightness, 500 * (labF(x) - fy), 200 * (fy - labF(z))]
}

/** A CIE Lab colour as sRGB, each channel near 0 to 1; a colour outside sRGB comes out past those ends. */
export function labToSrgb(
  lightness: number,
  a: number,
  b: number,
): [number, number, number] {
  const dark = lightness <= DARK_L
  const y = dark ? lightness / KAPPA : ((lightness + 16) / 116) ** 3
  const fy = dark ? LINEAR_SLOPE * y + OFFSET : (lightness + 16) / 116
  const x = labFInverse(a / 500 + fy) * WHITE_X
  const z = labFInverse(fy - b / 200) * WHITE_Z
  return [
    toGamma(3.240479 * x - 1.53715 * y - 0.498535 * z),
    toGamma(-0.969256 * x + 1.875991 * y + 0.041556 * z),
    toGamma(0.055648 * x - 0.204043 * y + 1.057311 * z),
  ]
}

/** Where each pixel of a side of `to` pixels reads from a side of `from` pixels, as OpenCV's linear resize does: from pixel centres, held at the ends. */
function samples(
  from: number,
  to: number,
): { at: Int32Array; next: Int32Array; share: Float32Array } {
  const at = new Int32Array(to)
  const next = new Int32Array(to)
  const share = new Float32Array(to)
  const scale = from / to
  for (let index = 0; index < to; index += 1) {
    const source = Math.min(from - 1, Math.max(0, (index + 0.5) * scale - 0.5))
    const low = Math.floor(source)
    at[index] = low
    next[index] = Math.min(from - 1, low + 1)
    share[index] = source - low
  }
  return { at, next, share }
}

/** Planes of `channels` values each, one after the other, scaled from `fromWidth × fromHeight` to `toWidth × toHeight` with OpenCV's linear resize. */
export function resizePlanes(
  planes: Float32Array,
  channels: number,
  fromWidth: number,
  fromHeight: number,
  toWidth: number,
  toHeight: number,
): Float32Array {
  const fromPlane = fromWidth * fromHeight
  if (planes.length !== channels * fromPlane)
    throw new RangeError(
      `Got ${planes.length} values, not ${channels} planes of ${fromWidth} × ${fromHeight}.`,
    )
  const columns = samples(fromWidth, toWidth)
  const rows = samples(fromHeight, toHeight)
  const toPlane = toWidth * toHeight
  const resized = new Float32Array(channels * toPlane)
  for (let channel = 0; channel < channels; channel += 1) {
    const source = channel * fromPlane
    const target = channel * toPlane
    for (let row = 0; row < toHeight; row += 1) {
      const top = source + (rows.at[row] ?? 0) * fromWidth
      const bottom = source + (rows.next[row] ?? 0) * fromWidth
      const down = rows.share[row] ?? 0
      for (let column = 0; column < toWidth; column += 1) {
        const left = columns.at[column] ?? 0
        const right = columns.next[column] ?? 0
        const across = columns.share[column] ?? 0
        const upper =
          (planes[top + left] ?? 0) * (1 - across) +
          (planes[top + right] ?? 0) * across
        const lower =
          (planes[bottom + left] ?? 0) * (1 - across) +
          (planes[bottom + right] ?? 0) * across
        resized[target + row * toWidth + column] =
          upper * (1 - down) + lower * down
      }
    }
  }
  return resized
}

function checkPicture(pixels: Uint8Array, width: number, height: number): void {
  if (width < 1 || height < 1) throw new RangeError('The picture is empty.')
  if (pixels.length !== width * height * RGBA)
    throw new RangeError(
      `Got ${pixels.length} bytes, not an RGBA picture of ${width} × ${height}.`,
    )
}

/** The picture's colour as RGB planes in 0 to 1. */
function rgbPlanes(
  pixels: Uint8Array,
  width: number,
  height: number,
): Float32Array {
  const plane = width * height
  const planes = new Float32Array(RGB * plane)
  for (let at = 0; at < plane; at += 1)
    for (let channel = 0; channel < RGB; channel += 1)
      planes[channel * plane + at] = (pixels[at * RGBA + channel] ?? 0) / MAX
  return planes
}

/** The model's input: the picture scaled to its `size` square, as three equal RGB planes of the grey its lightness makes. */
export function colouriseInput(
  pixels: Uint8Array,
  width: number,
  height: number,
  size: number,
): Float32Array {
  checkPicture(pixels, width, height)
  const square = resizePlanes(
    rgbPlanes(pixels, width, height),
    RGB,
    width,
    height,
    size,
    size,
  )
  const plane = size * size
  const input = new Float32Array(RGB * plane)
  for (let at = 0; at < plane; at += 1) {
    const [lightness] = srgbToLab(
      square[at] ?? 0,
      square[plane + at] ?? 0,
      square[2 * plane + at] ?? 0,
    )
    const [grey] = labToSrgb(lightness, 0, 0)
    input[at] = grey
    input[plane + at] = grey
    input[2 * plane + at] = grey
  }
  return input
}

/** The colourised picture as RGBA: the picture's own lightness and transparency, with the a and b the model gave for its `size` square scaled to the picture. */
export function colourisedPicture(
  pixels: Uint8Array,
  width: number,
  height: number,
  ab: Float32Array,
  size: number,
): Uint8Array {
  checkPicture(pixels, width, height)
  if (ab.length !== AB * size * size)
    throw new RangeError(
      `The model gave ${ab.length} values, not two planes of a ${size} × ${size} square.`,
    )
  const colour = resizePlanes(ab, AB, size, size, width, height)
  const plane = width * height
  const result = new Uint8Array(plane * RGBA)
  for (let at = 0; at < plane; at += 1) {
    const from = at * RGBA
    const [lightness] = srgbToLab(
      (pixels[from] ?? 0) / MAX,
      (pixels[from + 1] ?? 0) / MAX,
      (pixels[from + 2] ?? 0) / MAX,
    )
    const rgb = labToSrgb(lightness, colour[at] ?? 0, colour[plane + at] ?? 0)
    for (let channel = 0; channel < RGB; channel += 1)
      result[from + channel] = Math.round(
        Math.min(1, Math.max(0, rgb[channel] ?? 0)) * MAX,
      )
    result[from + RGB] = pixels[from + RGB] ?? MAX
  }
  return result
}
