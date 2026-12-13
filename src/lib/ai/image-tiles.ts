/**
 * The pixel work around a model that restores a picture square by square,
 * Denoise's and Deblur's (AI tools decisions 37 and 68), shared by the
 * server and the browser so both give the same picture. The model takes a
 * fixed square of RGB in 0 to 1, so a picture is cut into squares that
 * overlap; where two overlap, each fades out towards its edge and the two are
 * blended, so no seam shows. A square larger than the picture is filled by
 * repeating the picture's edge. The picture keeps its own transparency.
 */

/** How far, in pixels, neighbouring squares reach into each other on each side; they overlap by twice this at least. */
export const TILE_OVERLAP = 32

const RGBA = 4
const RGB = 3
const MAX = 255

/** One square of the picture: where its top-left corner is. */
export interface ImageTile {
  x: number
  y: number
}

/** Where the squares start along one side of `length` pixels, so they cover it and overlap by `2 × overlap` at least. */
export function tileOrigins(
  length: number,
  tile: number,
  overlap: number,
): number[] {
  const last = Math.max(0, length - tile)
  const step = Math.max(1, tile - 2 * overlap)
  const origins: number[] = []
  for (let at = 0; at < last; at += step) origins.push(at)
  origins.push(last)
  return origins
}

/** How much a square's pixel `index` counts along one side: fading towards an edge another square overlaps. */
function ramp(
  index: number,
  span: number,
  fadeStart: boolean,
  fadeEnd: boolean,
  width: number,
): number {
  let weight = 1
  if (fadeStart) weight = Math.min(weight, (index + 0.5) / width)
  if (fadeEnd) weight = Math.min(weight, (span - index - 0.5) / width)
  return weight
}

/** Cuts a picture into the model's squares, and blends what the model gives back into the restored picture. */
export class ImageTiles {
  readonly #width: number
  readonly #height: number
  readonly #tile: number
  readonly #overlap: number
  readonly #sums: Float32Array
  readonly #weights: Float32Array

  constructor(
    width: number,
    height: number,
    tile: number,
    overlap: number = TILE_OVERLAP,
  ) {
    if (width < 1 || height < 1) throw new RangeError('The picture is empty.')
    this.#width = width
    this.#height = height
    this.#tile = tile
    this.#overlap = overlap
    this.#sums = new Float32Array(width * height * RGB)
    this.#weights = new Float32Array(width * height)
  }

  get width(): number {
    return this.#width
  }

  get height(): number {
    return this.#height
  }

  /** The squares, row by row. */
  tiles(): ImageTile[] {
    const tiles: ImageTile[] = []
    const xs = tileOrigins(this.#width, this.#tile, this.#overlap)
    for (const y of tileOrigins(this.#height, this.#tile, this.#overlap))
      for (const x of xs) tiles.push({ x, y })
    return tiles
  }

  /** The model's input for one square: RGB planes in 0 to 1, the picture's edge repeated where the square passes it. */
  input(pixels: Uint8Array, { x, y }: ImageTile): Float32Array {
    const size = this.#tile
    const plane = size * size
    const input = new Float32Array(RGB * plane)
    for (let row = 0; row < size; row += 1) {
      const sourceY = Math.min(y + row, this.#height - 1)
      for (let column = 0; column < size; column += 1) {
        const sourceX = Math.min(x + column, this.#width - 1)
        const from = (sourceY * this.#width + sourceX) * RGBA
        const to = row * size + column
        for (let channel = 0; channel < RGB; channel += 1)
          input[channel * plane + to] = (pixels[from + channel] ?? 0) / MAX
      }
    }
    return input
  }

  /** Adds what the model gave for one square, faded towards the edges other squares overlap. */
  add({ x, y }: ImageTile, output: Float32Array): void {
    const size = this.#tile
    const plane = size * size
    if (output.length !== RGB * plane)
      throw new RangeError(
        `The model gave ${output.length} values, not the size of a ${size} × ${size} square.`,
      )
    const spanX = Math.min(size, this.#width - x)
    const spanY = Math.min(size, this.#height - y)
    const fade = 2 * this.#overlap
    const fadeLeft = x > 0
    const fadeRight = x + size < this.#width
    const fadeTop = y > 0
    const fadeBottom = y + size < this.#height
    for (let row = 0; row < spanY; row += 1) {
      const rowWeight = ramp(row, spanY, fadeTop, fadeBottom, fade)
      for (let column = 0; column < spanX; column += 1) {
        const weight =
          rowWeight * ramp(column, spanX, fadeLeft, fadeRight, fade)
        const at = (y + row) * this.#width + x + column
        const from = row * size + column
        this.#weights[at] = (this.#weights[at] ?? 0) + weight
        for (let channel = 0; channel < RGB; channel += 1) {
          const value = output[channel * plane + from] ?? 0
          this.#sums[at * RGB + channel] =
            (this.#sums[at * RGB + channel] ?? 0) + weight * value
        }
      }
    }
  }

  /** The restored picture as RGBA, with the transparency of `pixels`, once every square is added. */
  result(pixels: Uint8Array): Uint8Array {
    const count = this.#width * this.#height
    const result = new Uint8Array(count * RGBA)
    for (let at = 0; at < count; at += 1) {
      const weight = this.#weights[at] ?? 0
      if (weight <= 0)
        throw new RangeError('A square of the picture is missing.')
      for (let channel = 0; channel < RGB; channel += 1) {
        const value = (this.#sums[at * RGB + channel] ?? 0) / weight
        result[at * RGBA + channel] = Math.round(
          Math.min(1, Math.max(0, value)) * MAX,
        )
      }
      result[at * RGBA + RGB] = pixels[at * RGBA + RGB] ?? MAX
    }
    return result
  }
}
