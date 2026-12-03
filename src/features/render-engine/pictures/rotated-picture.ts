import { nodeKey } from '@/features/render-engine/passes/node-key'
import {
  filledRegion,
  SEE_THROUGH,
} from '@/features/render-engine/pictures/fill-picture'
import type { FillColour } from '@/features/render-engine/pictures/fill-picture'
import {
  areaName,
  checkArea,
  intersectAreas,
  wholeArea,
} from '@/features/render-engine/pictures/level-picture'
import type {
  Area,
  LevelPicture,
} from '@/features/render-engine/pictures/level-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import type { ColourEncoding } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { TextureSize } from '@/features/render-engine/renderer'
import { isWholeTurn, radians, turnPoint } from '@/lib/angle'
import { BYTE_MAX } from '@/lib/numbers'

/** Below this, a cosine or sine is a quarter turn's zero, so a quarter turn samples whole pixels. */
const ZERO_EPSILON = 1e-12
const QUARTER_TURN = 90
/** Bilinear sampling reads the pixel under a point and the next one. */
const BILINEAR_AFTER = 1
/** A pixel more each side, so the GPU's rounding of where a point falls never reads past the texture. */
const MARGIN = 1

function exact(value: number): number {
  return Math.abs(value) < ZERO_EPSILON ? 0 : value
}

interface Turn {
  cosine: number
  sine: number
  size: TextureSize
  /** Where the turned picture's top left pixel is, in turned coordinates. */
  left: number
  top: number
}

function isQuarterTurn(degrees: number): boolean {
  return degrees % QUARTER_TURN === 0
}

function turn(size: TextureSize, degrees: number): Turn {
  const angle = radians(degrees)
  const cosine = exact(Math.cos(angle))
  const sine = exact(Math.sin(angle))
  // libvips turns a quarter by moving whole pixels, so it starts from the
  // turned centres of the last pixels; any other angle starts from the
  // turned corners of the picture.
  const reach = isQuarterTurn(degrees) ? 1 : 0
  const right = size.width - reach
  const bottom = size.height - reach
  const corners = [
    { x: 0, y: 0 },
    { x: right, y: 0 },
    { x: 0, y: bottom },
    { x: right, y: bottom },
  ]
  let left = Number.POSITIVE_INFINITY
  let top = Number.POSITIVE_INFINITY
  for (const corner of corners) {
    const turned = turnPoint(corner, degrees)
    left = Math.min(left, exact(turned.x))
    top = Math.min(top, exact(turned.y))
  }
  return {
    cosine,
    sine,
    size: {
      width: Math.round(
        size.width * Math.abs(cosine) + size.height * Math.abs(sine),
      ),
      height: Math.round(
        size.width * Math.abs(sine) + size.height * Math.abs(cosine),
      ),
    },
    left: Math.round(left),
    top: Math.round(top),
  }
}

/** The size of a picture turned by `degrees`, as libvips sizes it: big enough for its turned corners, rounded. */
export function turnedSize(size: TextureSize, degrees: number): TextureSize {
  if (isWholeTurn(degrees)) return { width: size.width, height: size.height }
  return turn(size, degrees).size
}

/** The input pixels the shader samples for an area of the turned picture whose top left pixel is at `start` in turned coordinates, a pixel more each side, inside the input; undefined when they all lie past its edges. */
function sampledArea(
  turned: Turn,
  start: { x: number; y: number },
  area: Area,
  input: TextureSize,
): Area | undefined {
  const xs: number[] = []
  const ys: number[] = []
  for (const x of [start.x, start.x + area.width - 1]) {
    for (const y of [start.y, start.y + area.height - 1]) {
      xs.push(turned.cosine * x + turned.sine * y)
      ys.push(-turned.sine * x + turned.cosine * y)
    }
  }
  const left = Math.floor(Math.min(...xs)) - MARGIN
  const top = Math.floor(Math.min(...ys)) - MARGIN
  const right = Math.floor(Math.max(...xs)) + BILINEAR_AFTER + MARGIN + 1
  const bottom = Math.floor(Math.max(...ys)) + BILINEAR_AFTER + MARGIN + 1
  return intersectAreas(
    { left, top, width: right - left, height: bottom - top },
    wholeArea(input),
  )
}

/**
 * The background where a turned picture reaches nowhere near, as libvips
 * writes it: as it is, into colour it takes as premultiplied, so a
 * see-through background comes out divided by its alpha, cast down to whole
 * levels (as the Rotate program's `unreached`).
 */
export function unreached(background: FillColour): FillColour {
  const [r, g, b, alpha] = background.map((channel) =>
    Math.round(channel * BYTE_MAX),
  )
  if (alpha === undefined || alpha <= 0) return SEE_THROUGH
  const straight = (level: number | undefined): number =>
    Math.min(Math.floor(((level ?? 0) * BYTE_MAX) / alpha), BYTE_MAX) / BYTE_MAX
  return [straight(r), straight(g), straight(b), alpha / BYTE_MAX]
}

/**
 * A picture turned by `degrees`, clockwise, as Sharp's rotate does
 * (libvips): bilinear, premultiplied, `background` past the edges, written
 * straight. `encoding` says how the input holds its colour. The picture
 * itself for a whole turn.
 */
export function rotatedPicture(
  input: LevelPicture,
  degrees: number,
  encoding: ColourEncoding,
  background: FillColour,
): LevelPicture {
  if (isWholeTurn(degrees)) return input
  const turned = turn(input.drawn, degrees)
  return {
    size: input.size,
    drawn: turned.size,
    region(area) {
      checkArea(turned.size, area)
      const start = { x: turned.left + area.left, y: turned.top + area.top }
      const reads = sampledArea(turned, start, area, input.drawn)
      if (reads === undefined) return filledRegion(area, unreached(background))
      const before = input.region(reads)
      const uniforms = [
        turned.cosine,
        turned.sine,
        start.x,
        start.y,
        encoding,
        reads.left,
        reads.top,
        input.drawn.width,
        input.drawn.height,
        ...background,
      ]
      const key = nodeKey(
        before.drawn.key,
        RenderProgram.Rotate,
        String(degrees),
        uniforms.join(','),
        areaName(area),
      )
      return {
        nodes: [
          ...before.nodes,
          {
            kind: RenderNodeKind.Pass,
            key,
            program: RenderProgram.Rotate,
            inputs: [before.drawn.key],
            uniforms,
            width: area.width,
            height: area.height,
          },
        ],
        drawn: { key, width: area.width, height: area.height },
      }
    },
  }
}
