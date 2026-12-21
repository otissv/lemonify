/**
 * The pixel work around Face restoration's two models (AI tools decisions 41
 * to 45), shared by the server and the browser so both give the same picture.
 * YuNet looks at the picture fitted into a square and gives, for each anchor
 * of three grids, how sure it is that a face is there, the face's box and
 * five landmarks (the eyes, the nose and the corners of the mouth). Each face
 * kept is lined up with the five-point template the restoring model was
 * trained on, cut out at 512 × 512, restored, and blended back over a soft
 * edge, mixed with the original by Strength. The picture keeps its own
 * transparency.
 */

/** The side of the square a face is restored at. */
export const FACE_SIZE = 512
/** How far, in the face's own pixels, a restored face fades out towards its edge. */
export const FACE_EDGE = 40
/** The least score a face is restored at (decision 43). */
export const MIN_FACE_SCORE = 0.5
/** Boxes that overlap by more than this share of their union are one face. */
const OVERLAP = 0.3
/** A box with more than this share of itself inside a better box is the same face. */
const INSIDE = 0.5
/** The grids YuNet gives anchors on, by how many pixels apart they are. */
const STRIDES = [8, 16, 32] as const
const LANDMARKS = 5

const RGBA = 4
const RGB = 3
const MAX = 255
const HALF = MAX / 2

export interface Point {
  x: number
  y: number
}

export interface FaceBox {
  x: number
  y: number
  width: number
  height: number
}

/** One face found in the picture, in the picture's pixels. */
export interface Face {
  score: number
  box: FaceBox
  landmarks: ReadonlyArray<Point>
}

/** A map from one picture's pixels to another's: x' = a·x + b·y + c, y' = d·x + e·y + f. */
export type Affine = readonly [number, number, number, number, number, number]

/** YuNet's outputs by name, `cls_8` to `kps_32`. */
export type DetectorOutputs = Readonly<Record<string, Float32Array>>

/** Where the eyes, nose and mouth corners sit in the 512 × 512 faces the restoring model was trained on (FFHQ, as GFPGAN and RestoreFormer++ align them). */
export const FACE_TEMPLATE: ReadonlyArray<Point> = [
  { x: 192.98138, y: 239.94708 },
  { x: 318.90277, y: 240.1936 },
  { x: 256.63416, y: 314.01935 },
  { x: 201.26117, y: 371.41043 },
  { x: 313.08905, y: 371.15118 },
]

/** The names of YuNet's outputs, which a session asks for. */
export function detectorOutputNames(): string[] {
  const names: string[] = []
  for (const stride of STRIDES)
    for (const kind of ['cls', 'obj', 'bbox', 'kps'])
      names.push(`${kind}_${stride}`)
  return names
}

/** Reads channel `channel` of the RGBA picture at a point between pixels, the edge repeated past it. */
function sampled(
  pixels: Uint8Array | Float32Array,
  channels: number,
  width: number,
  height: number,
  x: number,
  y: number,
  channel: number,
): number {
  const cx = Math.min(Math.max(x, 0), width - 1)
  const cy = Math.min(Math.max(y, 0), height - 1)
  const x0 = Math.floor(cx)
  const y0 = Math.floor(cy)
  const x1 = Math.min(x0 + 1, width - 1)
  const y1 = Math.min(y0 + 1, height - 1)
  const fx = cx - x0
  const fy = cy - y0
  const at = (px: number, py: number): number =>
    pixels[(py * width + px) * channels + channel] ?? 0
  const top = at(x0, y0) * (1 - fx) + at(x1, y0) * fx
  const bottom = at(x0, y1) * (1 - fx) + at(x1, y1) * fx
  return top * (1 - fy) + bottom * fy
}

function requirePicture(width: number, height: number): void {
  if (width < 1 || height < 1) throw new RangeError('The picture is empty.')
}

/** YuNet's input: the picture fitted into a `size` square without stretching, top left, as BGR planes from 0 to 255; `scale` is how much it was scaled. */
export function detectorInput(
  pixels: Uint8Array,
  width: number,
  height: number,
  size: number,
): { input: Float32Array; scale: number } {
  requirePicture(width, height)
  const scale = Math.min(size / width, size / height)
  const fittedWidth = Math.min(size, Math.round(width * scale))
  const fittedHeight = Math.min(size, Math.round(height * scale))
  const plane = size * size
  const input = new Float32Array(RGB * plane)
  for (let row = 0; row < fittedHeight; row += 1) {
    const y = (row + 0.5) / scale - 0.5
    for (let column = 0; column < fittedWidth; column += 1) {
      const x = (column + 0.5) / scale - 0.5
      const to = row * size + column
      for (let channel = 0; channel < RGB; channel += 1)
        input[(RGB - 1 - channel) * plane + to] = sampled(
          pixels,
          RGBA,
          width,
          height,
          x,
          y,
          channel,
        )
    }
  }
  return { input, scale }
}

function output(
  outputs: DetectorOutputs,
  name: string,
  length: number,
): Float32Array {
  const values = outputs[name]
  if (values === undefined || values.length !== length)
    throw new RangeError(`The face finder gave no ${name} of the right size.`)
  return values
}

function unit(value: number): number {
  return Math.min(Math.max(value, 0), 1)
}

/** The faces of one grid scoring `minScore` or more, in the picture's pixels. */
function gridFaces(
  outputs: DetectorOutputs,
  size: number,
  scale: number,
  stride: number,
  minScore: number,
): Face[] {
  const columns = size / stride
  const anchors = columns * columns
  const cls = output(outputs, `cls_${stride}`, anchors)
  const obj = output(outputs, `obj_${stride}`, anchors)
  const box = output(outputs, `bbox_${stride}`, anchors * 4)
  const kps = output(outputs, `kps_${stride}`, anchors * LANDMARKS * 2)
  const faces: Face[] = []
  for (let at = 0; at < anchors; at += 1) {
    const score = Math.sqrt(unit(cls[at] ?? 0) * unit(obj[at] ?? 0))
    if (score < minScore) continue
    const column = at % columns
    const row = Math.floor(at / columns)
    const width = Math.exp(box[at * 4 + 2] ?? 0) * stride
    const height = Math.exp(box[at * 4 + 3] ?? 0) * stride
    const centreX = (column + (box[at * 4] ?? 0)) * stride
    const centreY = (row + (box[at * 4 + 1] ?? 0)) * stride
    const landmarks: Point[] = []
    for (let mark = 0; mark < LANDMARKS; mark += 1)
      landmarks.push({
        x: (((kps[at * 10 + mark * 2] ?? 0) + column) * stride) / scale,
        y: (((kps[at * 10 + mark * 2 + 1] ?? 0) + row) * stride) / scale,
      })
    faces.push({
      score,
      box: {
        x: (centreX - width / 2) / scale,
        y: (centreY - height / 2) / scale,
        width: width / scale,
        height: height / scale,
      },
      landmarks,
    })
  }
  return faces
}

/** Every face YuNet gives scoring `minScore` or more (decision 43), best first, in the picture's pixels; `scale` is `detectorInput`'s. */
export function detectedFaces(
  outputs: DetectorOutputs,
  size: number,
  scale: number,
  minScore: number = MIN_FACE_SCORE,
): Face[] {
  const faces: Face[] = []
  for (const stride of STRIDES)
    faces.push(...gridFaces(outputs, size, scale, stride, minScore))
  return faces.sort((first, second) => second.score - first.score)
}

function area(box: FaceBox): number {
  return box.width * box.height
}

function shared(first: FaceBox, second: FaceBox): number {
  const width =
    Math.min(first.x + first.width, second.x + second.width) -
    Math.max(first.x, second.x)
  const height =
    Math.min(first.y + first.height, second.y + second.height) -
    Math.max(first.y, second.y)
  return Math.max(0, width) * Math.max(0, height)
}

function sameFace(face: FaceBox, better: FaceBox): boolean {
  const common = shared(face, better)
  if (common / (area(face) + area(better) - common) > OVERLAP) return true
  return common / Math.min(area(face), area(better)) > INSIDE
}

/** One box per face: the best of boxes that overlap, and none lying mostly inside a better one, best first. */
export function keptFaces(faces: ReadonlyArray<Face>): Face[] {
  const kept: Face[] = []
  for (const face of [...faces].sort(
    (first, second) => second.score - first.score,
  ))
    if (!kept.some((better) => sameFace(face.box, better.box))) kept.push(face)
  return kept
}

/** The similarity (turn, scale and move, least squares) taking `landmarks` onto the template drawn at `size`, from the picture's pixels to the face's. */
export function faceAlignment(
  landmarks: ReadonlyArray<Point>,
  size: number = FACE_SIZE,
): Affine {
  if (landmarks.length !== FACE_TEMPLATE.length)
    throw new RangeError(`A face needs ${FACE_TEMPLATE.length} landmarks.`)
  const mean = (points: ReadonlyArray<Point>): Point => {
    let x = 0
    let y = 0
    for (const point of points) {
      x += point.x
      y += point.y
    }
    return { x: x / points.length, y: y / points.length }
  }
  const ratio = size / FACE_SIZE
  const template = FACE_TEMPLATE.map(({ x, y }) => ({
    x: x * ratio,
    y: y * ratio,
  }))
  const from = mean(landmarks)
  const to = mean(template)
  let dot = 0
  let cross = 0
  let spread = 0
  for (const [index, point] of landmarks.entries()) {
    const target = template[index] ?? to
    const x = point.x - from.x
    const y = point.y - from.y
    const u = target.x - to.x
    const v = target.y - to.y
    dot += x * u + y * v
    cross += x * v - y * u
    spread += x * x + y * y
  }
  if (spread === 0)
    throw new RangeError("The face's landmarks are all in one place.")
  const a = dot / spread
  const b = cross / spread
  return [
    a,
    -b,
    to.x - a * from.x + b * from.y,
    b,
    a,
    to.y - b * from.x - a * from.y,
  ]
}

/** The map back: from the face's pixels to the picture's. */
export function inverted([a, b, c, d, e, f]: Affine): Affine {
  const determinant = a * e - b * d
  if (determinant === 0) throw new RangeError('That map cannot be turned back.')
  return [
    e / determinant,
    -b / determinant,
    (b * f - c * e) / determinant,
    -d / determinant,
    a / determinant,
    (c * d - a * f) / determinant,
  ]
}

/** The restoring model's input: the face cut out at `size` × `size` through `toFace`, as RGB planes from -1 to 1. */
export function faceInput(
  pixels: Uint8Array,
  width: number,
  height: number,
  toFace: Affine,
  size: number = FACE_SIZE,
): Float32Array {
  requirePicture(width, height)
  const [a, b, c, d, e, f] = inverted(toFace)
  const plane = size * size
  const input = new Float32Array(RGB * plane)
  for (let row = 0; row < size; row += 1)
    for (let column = 0; column < size; column += 1) {
      const x = a * column + b * row + c
      const y = d * column + e * row + f
      for (let channel = 0; channel < RGB; channel += 1)
        input[channel * plane + row * size + column] =
          sampled(pixels, RGBA, width, height, x, y, channel) / HALF - 1
    }
  return input
}

/** Blends restored faces back into the picture, over a soft edge and mixed with the original by Strength. */
export class FaceBlend {
  readonly #pixels: Uint8Array
  readonly #width: number
  readonly #height: number
  readonly #strength: number
  readonly #size: number
  readonly #edge: number
  readonly #colours: Float32Array

  constructor(
    pixels: Uint8Array,
    width: number,
    height: number,
    strength: number,
    size: number = FACE_SIZE,
    edge: number = FACE_EDGE,
  ) {
    requirePicture(width, height)
    if (!(strength >= 0 && strength <= 1))
      throw new RangeError('Strength is from 0 to 1.')
    this.#pixels = pixels
    this.#width = width
    this.#height = height
    this.#strength = strength
    this.#size = size
    this.#edge = edge
    this.#colours = new Float32Array(width * height * RGB)
    for (let at = 0; at < width * height; at += 1)
      for (let channel = 0; channel < RGB; channel += 1)
        this.#colours[at * RGB + channel] = pixels[at * RGBA + channel] ?? 0
  }

  /** The part of the picture the face's square covers, as whole pixels inside the picture. */
  #reach(toPicture: Affine): {
    left: number
    top: number
    right: number
    bottom: number
  } {
    const [a, b, c, d, e, f] = toPicture
    const last = this.#size - 1
    const xs: number[] = []
    const ys: number[] = []
    for (const [u, v] of [
      [0, 0],
      [last, 0],
      [0, last],
      [last, last],
    ] as const) {
      xs.push(a * u + b * v + c)
      ys.push(d * u + e * v + f)
    }
    return {
      left: Math.max(0, Math.floor(Math.min(...xs))),
      top: Math.max(0, Math.floor(Math.min(...ys))),
      right: Math.min(this.#width - 1, Math.ceil(Math.max(...xs))),
      bottom: Math.min(this.#height - 1, Math.ceil(Math.max(...ys))),
    }
  }

  /** Blends one restored face, RGB planes from -1 to 1 lined up through `toFace`. */
  add(toFace: Affine, restored: Float32Array): void {
    const size = this.#size
    const plane = size * size
    if (restored.length !== RGB * plane)
      throw new RangeError(
        `The model gave ${restored.length} values, not a ${size} × ${size} face.`,
      )
    const face = new Float32Array(plane * RGB)
    for (let at = 0; at < plane; at += 1)
      for (let channel = 0; channel < RGB; channel += 1)
        face[at * RGB + channel] = Math.min(
          MAX,
          Math.max(0, ((restored[channel * plane + at] ?? 0) + 1) * HALF),
        )
    const [a, b, c, d, e, f] = toFace
    const last = size - 1
    const { left, top, right, bottom } = this.#reach(inverted(toFace))
    for (let y = top; y <= bottom; y += 1)
      for (let x = left; x <= right; x += 1) {
        const u = a * x + b * y + c
        const v = d * x + e * y + f
        const weight =
          unit(Math.min(u, v, last - u, last - v) / this.#edge) * this.#strength
        if (weight <= 0) continue
        const at = (y * this.#width + x) * RGB
        for (let channel = 0; channel < RGB; channel += 1) {
          const kept = this.#colours[at + channel] ?? 0
          this.#colours[at + channel] =
            kept +
            (sampled(face, RGB, size, size, u, v, channel) - kept) * weight
        }
      }
  }

  /** The picture with every face blended in, as RGBA with its own transparency. */
  result(): Uint8Array {
    const count = this.#width * this.#height
    const result = new Uint8Array(count * RGBA)
    for (let at = 0; at < count; at += 1) {
      for (let channel = 0; channel < RGB; channel += 1)
        result[at * RGBA + channel] = Math.round(
          this.#colours[at * RGB + channel] ?? 0,
        )
      result[at * RGBA + RGB] = this.#pixels[at * RGBA + RGB] ?? MAX
    }
    return result
  }
}
