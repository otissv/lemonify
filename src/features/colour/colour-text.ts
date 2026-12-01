import { COLOUR_NAMES } from '@/features/colour/colour-names'
import { HUE_MAX, hsvToRgb } from '@/features/colour/colour-model'
import { parseHex } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

const NUMBER = /^\d+(\.\d+)?$|^\.\d+$/
const THREE_NUMBERS = 3
const WITH_OPACITY = 4

/** The numbers after a prefix, split on commas, inside optional brackets; undefined unless there are three, or four with an opacity. */
function numbersAfter(text: string, prefix: string): number[] | undefined {
  if (!text.startsWith(prefix)) return undefined
  const rest = text.slice(prefix.length).replace(/^\((.*)\)$/, '$1')
  const parts = rest.split(',')
  if (parts.length !== THREE_NUMBERS && parts.length !== WITH_OPACITY)
    return undefined
  const numbers: number[] = []
  for (const part of parts) {
    if (!NUMBER.test(part)) return undefined
    numbers.push(Number(part))
  }
  return numbers
}

function within(value: number, max: number): boolean {
  return value >= 0 && value <= max
}

/** `rgb` and three numbers from 0 to 255, then an optional opacity from 0 to 1. */
function rgbOf(text: string): Rgba | undefined {
  const numbers = numbersAfter(text, 'rgb')
  if (numbers === undefined) return undefined
  const [r = 0, g = 0, b = 0, alpha = 1] = numbers
  if (![r, g, b].every((channel) => within(channel, BYTE_MAX))) return undefined
  if (!within(alpha, 1)) return undefined
  return { r: Math.round(r), g: Math.round(g), b: Math.round(b), alpha }
}

/** `hsb` and a hue from 0 to 360, saturation and brightness from 0 to 100, then an optional opacity from 0 to 1. */
function hsbOf(text: string): Rgba | undefined {
  const numbers = numbersAfter(text, 'hsb')
  if (numbers === undefined) return undefined
  const [h = 0, s = 0, v = 0, alpha = 1] = numbers
  if (!within(h, HUE_MAX) || !within(s, PERCENT) || !within(v, PERCENT))
    return undefined
  if (!within(alpha, 1)) return undefined
  return { ...hsvToRgb({ h, s: s / PERCENT, v: v / PERCENT }), alpha }
}

/**
 * A colour as a person types it, or undefined when it is not one. Spaces
 * and case do not matter. It reads `rgb 255, 128, 0` with an optional
 * opacity from 0 to 1 (`rgb255,128,0,0.5`), `hsb 17, 49, 100` with the
 * same optional opacity, hex with or without opacity (`#ff8000`,
 * `#ff800080`, `#f80`) and the CSS colour names (`red`).
 */
export function parseColourText(text: string): Rgba | undefined {
  const compact = text.replace(/\s+/g, '').toLowerCase()
  if (compact === '') return undefined
  if (compact.startsWith('#')) return parseHex(compact)
  const named = COLOUR_NAMES.get(compact)
  if (named !== undefined) return parseHex(`#${named}`)
  return rgbOf(compact) ?? hsbOf(compact)
}
