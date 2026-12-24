import { labToLight, lightToLab, luminance } from '@/features/colour/lab'
import { linearToSrgb, srgbToLinear } from '@/features/luts/lut-lookup'
import type { LayerBlend } from '@/features/pipeline/layer'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { ColourOperation } from '@/features/render-engine/programs'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

/** Red, green and blue as sRGB values, 0 to 1 for a colour a picture holds, and past either end between the steps of a recipe. */
export type RecipeColour = [red: number, green: number, blue: number]

/** Changes a colour in place. */
export type ColourChange = (colour: RecipeColour) => void

const HALF_LEVEL = 0.5
const MIDDLE_LIGHTNESS = 0.5
const DEGREES_IN_HALF_TURN = 180

function set(
  colour: RecipeColour,
  [red, green, blue]: Readonly<RecipeColour>,
): void {
  colour[0] = red
  colour[1] = green
  colour[2] = blue
}

function setLight(
  colour: RecipeColour,
  [red, green, blue]: Readonly<RecipeColour>,
): void {
  colour[0] = linearToSrgb(red)
  colour[1] = linearToSrgb(green)
  colour[2] = linearToSrgb(blue)
}

function lightGrey([red, green, blue]: Readonly<RecipeColour>): number {
  return luminance(srgbToLinear(red), srgbToLinear(green), srgbToLinear(blue))
}

function negate(colour: RecipeColour): void {
  set(colour, [1 - colour[0], 1 - colour[1], 1 - colour[2]])
}

function greyscale(colour: RecipeColour): void {
  const grey = linearToSrgb(lightGrey(colour))
  set(colour, [grey, grey, grey])
}

type NumberAt = (index: number) => number

function linear(at: NumberAt): ColourChange {
  const times: RecipeColour = [at(1), at(2), at(3)]
  const plus: RecipeColour = [
    at(4) / BYTE_MAX,
    at(5) / BYTE_MAX,
    at(6) / BYTE_MAX,
  ]
  return (colour) => {
    colour[0] = colour[0] * times[0] + plus[0]
    colour[1] = colour[1] * times[1] + plus[1]
    colour[2] = colour[2] * times[2] + plus[2]
  }
}

function recomb(at: NumberAt): ColourChange {
  return (colour) => {
    const [red, green, blue] = colour
    colour[0] = at(1) * red + at(2) * green + at(3) * blue
    colour[1] = at(4) * red + at(5) * green + at(6) * blue
    colour[2] = at(7) * red + at(8) * green + at(9) * blue
  }
}

/** A value passes when the 8-bit level nearest it is at least the threshold, as it would in a picture. */
function threshold(at: NumberAt): ColourChange {
  const limit = at(1) - HALF_LEVEL
  const passes = (value: number): number => (value * BYTE_MAX >= limit ? 1 : 0)
  const ofGrey = at(2) === 1
  return (colour) => {
    if (ofGrey) greyscale(colour)
    set(colour, [passes(colour[0]), passes(colour[1]), passes(colour[2])])
  }
}

/** Darkened by gamma and brightened by gamma out at once; a value below 0 mirrors the one above it. */
function gamma(at: NumberAt): ColourChange {
  const power = at(1) / at(2)
  const raised = (value: number): number =>
    Math.sign(value) * Math.abs(value) ** power
  return (colour) => {
    set(colour, [raised(colour[0]), raised(colour[1]), raised(colour[2])])
  }
}

/** The tint is weighted by lightness, all of it at middle grey and none at black, white or past them. */
function tint(at: NumberAt): ColourChange {
  const strength = at(3)
  const tinted: RecipeColour = [0, 0, 0]
  return (colour) => {
    const grey = lightGrey(colour)
    const [lightness] = lightToLab(grey, grey, grey)
    const share = lightness / PERCENT - MIDDLE_LIGHTNESS
    const weight = Math.max(0, 1 - 4 * share * share)
    setLight(tinted, labToLight(lightness, weight * at(1), weight * at(2)))
    colour[0] += (tinted[0] - colour[0]) * strength
    colour[1] += (tinted[1] - colour[1]) * strength
    colour[2] += (tinted[2] - colour[2]) * strength
  }
}

/** Chroma scaled and hue turned together, by turning and scaling a and b. */
function modulate(at: NumberAt): ColourChange {
  const turn = (at(3) * Math.PI) / DEGREES_IN_HALF_TURN
  const cosine = at(2) * Math.cos(turn)
  const sine = at(2) * Math.sin(turn)
  return (colour) => {
    const [lightness, a, b] = lightToLab(
      srgbToLinear(colour[0]),
      srgbToLinear(colour[1]),
      srgbToLinear(colour[2]),
    )
    setLight(
      colour,
      labToLight(
        lightness * at(1) + at(4),
        a * cosine - b * sine,
        a * sine + b * cosine,
      ),
    )
  }
}

/** What a colour step does to a colour, by its `ColourOperation` and numbers, as `RenderProgram.RecipeColour` does it on the GPU. */
export function colourChange(numbers: ReadonlyArray<number>): ColourChange {
  const at: NumberAt = (index) => numbers[index] ?? 0
  switch (numbers[0]) {
    case ColourOperation.Negate:
      return negate
    case ColourOperation.Linear:
      return linear(at)
    case ColourOperation.Recomb:
      return recomb(at)
    case ColourOperation.Threshold:
      return threshold(at)
    case ColourOperation.Greyscale:
      return greyscale
    case ColourOperation.Gamma:
      return gamma(at)
    case ColourOperation.Tint:
      return tint(at)
    case ColourOperation.Modulate:
      return modulate(at)
    default:
      throw new RangeError('This operation does not change a colour alone.')
  }
}

function held(value: number): number {
  return Math.min(1, Math.max(0, value))
}

function screen(s: number, b: number): number {
  return s + b - s * b
}

function hardLight(s: number, b: number): number {
  return s <= 0.5 ? 2 * s * b : 1 - 2 * (1 - s) * (1 - b)
}

function softLight(source: number, below: number): number {
  const s = held(source)
  const b = held(below)
  if (s <= 0.5) return b - (1 - 2 * s) * b * (1 - b)
  const d = b <= 0.25 ? ((16 * b - 12) * b + 4) * b : Math.sqrt(b)
  return b + (2 * s - 1) * (d - b)
}

function dodge(source: number, below: number): number {
  const s = held(source)
  return s < 1 ? Math.min(1, held(below) / (1 - s)) : 1
}

function burn(source: number, below: number): number {
  const s = held(source)
  return s > 0 ? 1 - Math.min(1, (1 - held(below)) / s) : 0
}

/** One channel of each blend mode, source `s` over `b`, as libvips has them. The ones that divide or take a root are defined from 0 to 1 only, so they hold what they are given. */
const BLEND_CHANNEL: Readonly<
  Record<LayerBlend, (s: number, b: number) => number>
> = {
  normal: (s) => s,
  multiply: (s, b) => s * b,
  screen,
  overlay: (s, b) => hardLight(b, s),
  darken: Math.min,
  lighten: Math.max,
  'colour-dodge': dodge,
  'colour-burn': burn,
  'hard-light': hardLight,
  'soft-light': softLight,
  difference: (s, b) => Math.abs(s - b),
  exclusion: (s, b) => s + b - 2 * s * b,
}

/**
 * Mixes a step's result, `after`, over the colour before it, in place, as
 * the engine blends a step on an opaque picture: libvips blends the source
 * already multiplied by its opacity.
 */
export function blendOver(
  before: Readonly<RecipeColour>,
  after: RecipeColour,
  blend: StepBlend,
): void {
  const share = blend.opacity / PERCENT
  const channel = BLEND_CHANNEL[blend.mode]
  const mixed = (over: number, under: number): number => {
    const blended =
      blend.mode === 'normal' ? over : channel(over * share, under)
    return (1 - share) * under + share * blended
  }
  after[0] = mixed(after[0], before[0])
  after[1] = mixed(after[1], before[1])
  after[2] = mixed(after[2], before[2])
}
