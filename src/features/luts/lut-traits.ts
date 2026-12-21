import type { Lut } from './lut.ts'
import { sampleLut } from './lut-lookup.ts'

/** The dominant thing a LUT does to colour; a standard LUT's subcategory. */
export enum LutTrait {
  Monochrome = 'black-and-white',
  TealOrange = 'teal-orange',
  Warm = 'warm',
  Cool = 'cool',
  GreenTint = 'green-tint',
  MagentaTint = 'magenta-tint',
  Faded = 'faded',
  HighContrast = 'high-contrast',
  Soft = 'soft',
  Vivid = 'vivid',
  Muted = 'muted',
  Bright = 'bright',
  Dark = 'dark',
  Natural = 'natural',
}

export const LUT_TRAIT_LABELS: Readonly<Record<LutTrait, string>> = {
  [LutTrait.Monochrome]: 'Black and white',
  [LutTrait.TealOrange]: 'Teal and orange',
  [LutTrait.Warm]: 'Warm',
  [LutTrait.Cool]: 'Cool',
  [LutTrait.GreenTint]: 'Green tint',
  [LutTrait.MagentaTint]: 'Magenta tint',
  [LutTrait.Faded]: 'Faded',
  [LutTrait.HighContrast]: 'High contrast',
  [LutTrait.Soft]: 'Soft',
  [LutTrait.Vivid]: 'Vivid',
  [LutTrait.Muted]: 'Muted',
  [LutTrait.Bright]: 'Bright',
  [LutTrait.Dark]: 'Dark',
  [LutTrait.Natural]: 'Natural',
}

const PHRASES: Readonly<Record<LutTrait, string>> = {
  [LutTrait.Monochrome]: 'black and white',
  [LutTrait.TealOrange]: 'teal shadows with orange highlights',
  [LutTrait.Warm]: 'warm cast',
  [LutTrait.Cool]: 'cool cast',
  [LutTrait.GreenTint]: 'green tint',
  [LutTrait.MagentaTint]: 'magenta tint',
  [LutTrait.Faded]: 'lifted blacks',
  [LutTrait.HighContrast]: 'strong contrast',
  [LutTrait.Soft]: 'soft contrast',
  [LutTrait.Vivid]: 'rich colour',
  [LutTrait.Muted]: 'muted colour',
  [LutTrait.Bright]: 'brighter mid-tones',
  [LutTrait.Dark]: 'darker mid-tones',
  [LutTrait.Natural]: 'colours close to the original',
}

/** How far each measure moves for a trait to be worth naming. */
const NOTICEABLE = {
  warmth: 0.05,
  tint: 0.035,
  split: 0.09,
  black: 0.07,
  contrast: 0.18,
  saturation: 0.18,
  brightness: 0.06,
} as const
/** The most colour, on average, a black and white LUT leaves. */
const MONOCHROME_CHROMA = 0.05
/** How many traits a description names. */
const DESCRIBED = 3

type Colour = [number, number, number]

const RAMP = [0.1, 0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9]
const COLOURS: ReadonlyArray<Colour> = [
  [0.75, 0.25, 0.25],
  [0.25, 0.75, 0.25],
  [0.25, 0.25, 0.75],
  [0.75, 0.75, 0.25],
  [0.25, 0.75, 0.75],
  [0.75, 0.25, 0.75],
  [0.8, 0.6, 0.5],
  [0.4, 0.55, 0.7],
]

function mean(values: ReadonlyArray<number>): number {
  let total = 0
  for (const value of values) total += value
  return total / values.length
}

const luma = ([red, green, blue]: Colour): number =>
  0.2126 * red + 0.7152 * green + 0.0722 * blue
const chroma = (colour: Colour): number =>
  Math.max(...colour) - Math.min(...colour)
const warmthOf = ([red, , blue]: Colour): number => red - blue
const tintOf = ([red, green, blue]: Colour): number => green - (red + blue) / 2

/** How much colour is gained, apart from what a change of contrast alone adds. */
function saturationChange(lut: Lut, after: number): number {
  const low = luma(sampleLut(lut, 0.25, 0.25, 0.25))
  const high = luma(sampleLut(lut, 0.75, 0.75, 0.75))
  const stretch = Math.max(1, (high - low) / 0.5)
  return after / mean(COLOURS.map(chroma)) / stretch - 1
}

function measure(lut: Lut) {
  const grey = (value: number): Colour => sampleLut(lut, value, value, value)
  const ramp = RAMP.map(grey)
  const colours = COLOURS.map((colour) => sampleLut(lut, ...colour))
  const shadows = warmthOf(grey(0.2))
  const highlights = warmthOf(grey(0.8))
  return {
    chroma: mean(colours.map(chroma)),
    saturation: saturationChange(lut, mean(colours.map(chroma))),
    warmth: mean(ramp.map(warmthOf)),
    tint: mean(ramp.map(tintOf)),
    split: shadows < 0 && highlights > 0 ? highlights - shadows : 0,
    black: luma(grey(0)),
    contrast: (luma(grey(0.75)) - luma(grey(0.25))) / 0.5 - 1,
    brightness: mean(ramp.map(luma)) - mean(RAMP),
  }
}

/** Each trait the LUT shows, strongest first; strength 1 is just noticeable. */
function traitsOf(lut: Lut): LutTrait[] {
  const found = measure(lut)
  const scores: Array<[LutTrait, number]> = [
    [LutTrait.TealOrange, found.split / NOTICEABLE.split],
    [LutTrait.Warm, found.warmth / NOTICEABLE.warmth],
    [LutTrait.Cool, -found.warmth / NOTICEABLE.warmth],
    [LutTrait.GreenTint, found.tint / NOTICEABLE.tint],
    [LutTrait.MagentaTint, -found.tint / NOTICEABLE.tint],
    [LutTrait.Faded, found.black / NOTICEABLE.black],
    [LutTrait.HighContrast, found.contrast / NOTICEABLE.contrast],
    [LutTrait.Soft, -found.contrast / NOTICEABLE.contrast],
    [LutTrait.Vivid, found.saturation / NOTICEABLE.saturation],
    [LutTrait.Muted, -found.saturation / NOTICEABLE.saturation],
    [LutTrait.Bright, found.brightness / NOTICEABLE.brightness],
    [LutTrait.Dark, -found.brightness / NOTICEABLE.brightness],
  ]
  const monochrome = found.chroma < MONOCHROME_CHROMA
  const strong = scores
    .filter(([trait, score]) => score >= 1 && !(monochrome && coloured(trait)))
    .sort(([, a], [, b]) => b - a)
    .map(([trait]) => trait)
  if (monochrome) return [LutTrait.Monochrome, ...strong]
  return strong.length > 0 ? strong : [LutTrait.Natural]
}

/** Whether the trait says something about colour, which a black and white LUT has none of. */
function coloured(trait: LutTrait): boolean {
  return trait === LutTrait.Muted || trait === LutTrait.Vivid
}

function sentence(words: string): string {
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}`
}

export type LutDescription = {
  trait: LutTrait
  /** The two strongest traits, as a name starts. */
  phrase: string
  description: string
}

/** What a LUT does to colour, worked out from its values. */
export function describeLut(lut: Lut): LutDescription {
  const traits = traitsOf(lut)
  const [trait = LutTrait.Natural, second] = traits
  const first = LUT_TRAIT_LABELS[trait]
  const phrase =
    second === undefined
      ? first
      : `${first} ${LUT_TRAIT_LABELS[second].toLowerCase()}`
  const words = traits.slice(0, DESCRIBED).map((each) => PHRASES[each])
  return { trait, phrase, description: `${sentence(words.join(', '))}.` }
}
