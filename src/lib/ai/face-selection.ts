import { detectedFaces, detectorInput, keptFaces } from './face-restore.ts'
import type { DetectorOutputs, Face } from './face-restore.ts'

/**
 * Face selection's pixel work (AI tools decisions 50 to 53), shared by the
 * server and the browser so both select the same faces. YuNet sees a fixed
 * 640 × 640 square, so the faces of a crowd are too small for it when it
 * sees the whole picture. It is shown the whole picture, then overlapping
 * tiles of 640 and of 320 pixels at full size, and the faces it finds are
 * joined into one box per face. Each face is covered by an ellipse a
 * quarter larger than its box, so the hair and ears are covered too, with
 * a soft edge, times the layer's own opacity.
 */

/** The sides of the tiles the picture is searched in, besides the whole picture (decision 51). */
export const FACE_TILES = [640, 320] as const
/** How much of a tile the next one covers again, so a face cut by one tile's edge is whole in another. */
export const FACE_TILE_OVERLAP = 0.25
/** How much larger than the face's box the ellipse over it is (decision 53). */
export const FACE_COVER_GROWTH = 1.25
/** The share of the ellipse's radius over which it fades to black. */
export const FACE_COVER_FEATHER = 0.2

const RGBA = 4
const MAX = 255

/** A part of the picture, in its pixels. */
export interface Region {
  left: number
  top: number
  width: number
  height: number
}

/** Finds the faces of an RGBA picture, in its own pixels. */
export type FaceFinder = (
  pixels: Uint8Array,
  width: number,
  height: number,
) => Promise<Face[]>

/** The search was stopped before it finished. */
export class FaceSearchCancelledError extends Error {
  constructor() {
    super('The face search was cancelled.')
    this.name = 'FaceSearchCancelledError'
  }
}

/** Where tiles of `tile` pixels start along a side of `length`, the last ending at the side's end. */
function starts(length: number, tile: number): number[] {
  if (length <= tile) return [0]
  const step = Math.round(tile * (1 - FACE_TILE_OVERLAP))
  const found: number[] = []
  for (let at = 0; at + tile < length; at += step) found.push(at)
  found.push(length - tile)
  return found
}

/** The whole picture first, then every tile of each size smaller than its longer side (decision 51). */
export function faceRegions(width: number, height: number): Region[] {
  const regions: Region[] = [{ left: 0, top: 0, width, height }]
  for (const tile of FACE_TILES) {
    if (Math.max(width, height) <= tile) continue
    for (const top of starts(height, tile))
      for (const left of starts(width, tile))
        regions.push({
          left,
          top,
          width: Math.min(tile, width),
          height: Math.min(tile, height),
        })
  }
  return regions
}

function cropped(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  region: Region,
): Uint8Array {
  const crop = new Uint8Array(region.width * region.height * RGBA)
  for (let row = 0; row < region.height; row += 1) {
    const from = ((region.top + row) * width + region.left) * RGBA
    crop.set(
      pixels.subarray(from, from + region.width * RGBA),
      row * region.width * RGBA,
    )
  }
  return crop
}

/** Every face in the picture, searched for in each region, one box per face, best first, in the picture's pixels. */
export async function findFaces(
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
  find: FaceFinder,
  isCancelled: () => boolean = () => false,
): Promise<Face[]> {
  const found: Face[] = []
  for (const region of faceRegions(width, height)) {
    if (isCancelled()) throw new FaceSearchCancelledError()
    const faces = await find(
      cropped(pixels, width, region),
      region.width,
      region.height,
    )
    for (const face of faces)
      found.push({
        score: face.score,
        box: {
          ...face.box,
          x: face.box.x + region.left,
          y: face.box.y + region.top,
        },
        landmarks: face.landmarks.map((point) => ({
          x: point.x + region.left,
          y: point.y + region.top,
        })),
      })
  }
  return keptFaces(found)
}

/** YuNet as a `FaceFinder`: the picture fitted into its `size` square, run, and its faces scoring at least the least score read back (decision 50). */
export function yunetFinder(
  size: number,
  run: (input: Float32Array) => Promise<DetectorOutputs>,
): FaceFinder {
  return async (pixels, width, height) => {
    const { input, scale } = detectorInput(pixels, width, height, size)
    return detectedFaces(await run(input), size, scale)
  }
}

/** How white a pixel at `distance` (1 on the ellipse) from the centre is. */
function coverAt(distance: number): number {
  if (distance >= 1) return 0
  const inner = 1 - FACE_COVER_FEATHER
  if (distance <= inner) return 1
  const fade = (1 - distance) / FACE_COVER_FEATHER
  return fade * fade * (3 - 2 * fade)
}

function coverFace(
  cover: Float32Array,
  face: Face,
  width: number,
  height: number,
): void {
  const centreX = face.box.x + face.box.width / 2
  const centreY = face.box.y + face.box.height / 2
  const radiusX = (face.box.width / 2) * FACE_COVER_GROWTH
  const radiusY = (face.box.height / 2) * FACE_COVER_GROWTH
  if (radiusX <= 0 || radiusY <= 0) return
  const left = Math.max(0, Math.floor(centreX - radiusX))
  const right = Math.min(width, Math.ceil(centreX + radiusX))
  const top = Math.max(0, Math.floor(centreY - radiusY))
  const bottom = Math.min(height, Math.ceil(centreY + radiusY))
  for (let y = top; y < bottom; y += 1) {
    const dy = (y + 0.5 - centreY) / radiusY
    for (let x = left; x < right; x += 1) {
      const dx = (x + 0.5 - centreX) / radiusX
      const value = coverAt(Math.sqrt(dx * dx + dy * dy))
      const at = y * width + x
      if (value > (cover[at] ?? 0)) cover[at] = value
    }
  }
}

/** The faces as greys of the picture's size: each an ellipse a quarter larger than its box, with a soft edge, times the layer's own opacity (decision 53). */
export function faceCover(
  faces: ReadonlyArray<Face>,
  pixels: Uint8Array | Uint8ClampedArray,
  width: number,
  height: number,
): Uint8Array {
  const cover = new Float32Array(width * height)
  for (const face of faces) coverFace(cover, face, width, height)
  const greys = new Uint8Array(width * height)
  for (let at = 0; at < greys.length; at += 1) {
    const alpha = (pixels[at * RGBA + 3] ?? 0) / MAX
    greys[at] = Math.round((cover[at] ?? 0) * alpha * MAX)
  }
  return greys
}
