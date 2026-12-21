import { COLOUR_NAMES } from '@/features/colour/colour-names'
import { parseHex } from '@/features/colour/colour-value'
import type { FillColour } from '@/features/render-engine/pictures/fill-picture'
import { BYTE_MAX } from '@/lib/numbers'

/** A colour as Sharp reads one: red, green and blue as given, 0 to 255, and alpha as a whole level, 0 to 255. */
export interface SharpRgba {
  r: number
  g: number
  b: number
  alpha: number
}

interface ColourObject {
  r: number
  g: number
  b: number
  alpha?: number
}

function isColourObject(value: unknown): value is ColourObject {
  if (typeof value !== 'object' || value === null) return false
  const { r, g, b, alpha } = value as Record<string, unknown>
  const channels = [r, g, b].every((channel) => typeof channel === 'number')
  return channels && (alpha === undefined || typeof alpha === 'number')
}

function fromText(text: string): SharpRgba | undefined {
  const named = COLOUR_NAMES.get(text)
  const hex = parseHex(named === undefined ? text : `#${named}`)
  if (hex === undefined) return undefined
  return {
    r: hex.r,
    g: hex.g,
    b: hex.b,
    alpha: Math.round(hex.alpha * BYTE_MAX),
  }
}

/**
 * A colour option as Sharp reads it (`_getBackgroundColourOption`): hex,
 * a CSS colour name or `{ r, g, b, alpha }`, its alpha made a whole level.
 * Undefined for any other way of writing a colour, such as `rgb()` or
 * `hsl()`, which the browser does not read as Sharp does, so the server
 * draws a step that has one (decision 31 of the browser preview to-do).
 */
export function sharpColour(value: unknown): SharpRgba | undefined {
  if (typeof value === 'string') return fromText(value)
  if (!isColourObject(value)) return undefined
  const { r, g, b, alpha = 1 } = value
  return { r, g, b, alpha: Math.round(alpha * BYTE_MAX) }
}

/** A colour Sharp reads as a background, as the engine's programs take it, 0 to 1; undefined when the browser does not read it as Sharp does. */
export function sharpBackground(value: unknown): FillColour | undefined {
  const colour = sharpColour(value)
  if (colour === undefined) return undefined
  const { r, g, b, alpha } = colour
  return [r / BYTE_MAX, g / BYTE_MAX, b / BYTE_MAX, alpha / BYTE_MAX]
}

/** libvips' sRGB to XYZ, as its colourspace conversion has it, to four places. */
const TO_XYZ = [
  [0.4124, 0.3576, 0.1805],
  [0.2126, 0.7152, 0.0722],
  [0.0193, 0.1192, 0.9505],
] as const

/** The D65 white libvips' Lab is relative to. */
const WHITE = [95.047, 100, 108.883] as const

const LAB_KNEE = 0.008856
const LAB_SLOPE = 7.787
const LAB_OFFSET = 16 / 116
const XYZ_SCALE = 100
const A_SCALE = 500
const B_SCALE = 200
const SRGB_KNEE = 0.04045
const SRGB_SLOPE = 12.92
const SRGB_OFFSET = 0.055
const SRGB_GAMMA = 2.4

function linearLight(level: number): number {
  const share = level / BYTE_MAX
  if (share <= SRGB_KNEE) return share / SRGB_SLOPE
  return ((share + SRGB_OFFSET) / (1 + SRGB_OFFSET)) ** SRGB_GAMMA
}

function labCurve(share: number): number {
  return share > LAB_KNEE ? Math.cbrt(share) : LAB_SLOPE * share + LAB_OFFSET
}

type Triple = readonly [number, number, number]

function xyzOf(light: Triple, row: Triple): number {
  return XYZ_SCALE * (row[0] * light[0] + row[1] * light[1] + row[2] * light[2])
}

/** The a and b of a colour in CIE Lab, as libvips converts a float sRGB colour. */
function labAb(colour: SharpRgba): { a: number; b: number } {
  const light: Triple = [
    linearLight(colour.r),
    linearLight(colour.g),
    linearLight(colour.b),
  ]
  const [toX, toY, toZ] = TO_XYZ
  const [whiteX, whiteY, whiteZ] = WHITE
  const fx = labCurve(xyzOf(light, toX) / whiteX)
  const fy = labCurve(xyzOf(light, toY) / whiteY)
  const fz = labCurve(xyzOf(light, toZ) / whiteZ)
  return { a: A_SCALE * (fx - fy), b: B_SCALE * (fy - fz) }
}

/** What the browser tints by. */
export interface Tint {
  /** The colour's a and b in Lab, which libvips' tint weights by each grey's lightness. */
  a: number
  b: number
  /** How much of the tinted picture is mixed in, 0 to 1: the colour's alpha, as the server mixes it (`blend-tint.ts`). */
  strength: number
}

export function tintOf(colour: SharpRgba): Tint {
  return { ...labAb(colour), strength: colour.alpha / BYTE_MAX }
}
