import { COLOUR_NAMES } from '@/features/colour/colour-names'
import { parseHex } from '@/features/colour/colour-value'
import { lightToLab } from '@/features/colour/lab'
import { srgbToLinear } from '@/features/luts/lut-lookup'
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

/** The a and b of a colour in CIE Lab, as libvips converts a float sRGB colour. */
function labAb(colour: SharpRgba): { a: number; b: number } {
  const [, a, b] = lightToLab(
    srgbToLinear(colour.r / BYTE_MAX),
    srgbToLinear(colour.g / BYTE_MAX),
    srgbToLinear(colour.b / BYTE_MAX),
  )
  return { a, b }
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
