import { z } from 'zod'

/** Numbers sent as they are, for the many a stroke has: four for each dab. */
const NumbersSchema = z.custom<Float32Array<ArrayBuffer>>(
  (value) =>
    value instanceof Float32Array && value.buffer instanceof ArrayBuffer,
  'Not numbers in an ArrayBuffer.',
)

/** Numbers of a dab's instance, as `RenderProgram.Dab` and the smudge programs read them: its middle (x, y) and radii (across, down). */
export const DAB_NUMBERS = 4

/** A stroke's clip: its four corners (x, y each), in the pixels of the picture it is drawn on. */
const ClipSchema = z.array(z.number()).length(8).readonly()

const ShareSchema = z.number().min(0).max(1)

export const StrokeDrawKind = {
  /** Paint laid over the picture, or the eraser taking it away: dabs drawn together, then put on (`stroke-svg.ts`). */
  Lay: 'lay',
  /** Colour dragged along the path, one dab after another (`smudge.ts`). */
  Smudge: 'smudge',
} as const

export const LayDrawSchema = z.object({
  kind: z.literal(StrokeDrawKind.Lay),
  /** Takes the picture away where the dabs are, rather than laying colour on it. */
  erase: z.boolean(),
  colour: z.tuple([ShareSchema, ShareSchema, ShareSchema]),
  hardness: ShareSchema,
  flow: ShareSchema,
  opacity: ShareSchema,
  clip: ClipSchema,
  /** Each dab's middle and radii, in the picture's pixels: for a stroke being drawn, the dabs that stay as they are in every later change of it, else all of them. */
  dabs: NumbersSchema,
  /** For a stroke being drawn, the dabs after those, which a later change may move: drawn for this change only. */
  rest: NumbersSchema.optional(),
})

const WholeSchema = z.number().int()

export const SmudgeDrawSchema = z.object({
  kind: z.literal(StrokeDrawKind.Smudge),
  /** The share of the colour it carries kept at each dab. */
  keep: ShareSchema,
  hardness: ShareSchema,
  clip: ClipSchema,
  /** The part of the picture that is the painting; a smudge reads and changes nothing off it. */
  painting: z.object({
    left: WholeSchema,
    top: WholeSchema,
    right: WholeSchema,
    bottom: WholeSchema,
  }),
  /** How far the brush reaches each way from its middle, in whole pixels. */
  reach: z.tuple([WholeSchema.nonnegative(), WholeSchema.nonnegative()]),
  /** Each dab's middle, on whole pixels, and radii; the first picks the colour up. */
  dabs: NumbersSchema,
})

/** One stroke as the engine draws it on a picture, in that picture's pixels. */
export const StrokeDrawSchema = z.discriminatedUnion('kind', [
  LayDrawSchema,
  SmudgeDrawSchema,
])

export type LayDraw = z.infer<typeof LayDrawSchema>
export type SmudgeDraw = z.infer<typeof SmudgeDrawSchema>
export type StrokeDraw = z.infer<typeof StrokeDrawSchema>

/** How many dabs a paint or eraser stroke has: its settled ones and the rest after them. */
export function dabCount(draw: LayDraw): number {
  return (draw.dabs.length + (draw.rest?.length ?? 0)) / DAB_NUMBERS
}

/** The numbers of a paint or eraser stroke's dabs from `from` up to `to`, its settled ones and the rest after them taken as one list. */
export function dabsBetween(
  draw: LayDraw,
  from: number,
  to: number = dabCount(draw),
): Float32Array<ArrayBuffer> {
  const start = from * DAB_NUMBERS
  const end = to * DAB_NUMBERS
  const settled = draw.dabs.length
  const rest = draw.rest ?? new Float32Array(0)
  if (end <= settled) return draw.dabs.slice(start, end)
  if (start >= settled) return rest.slice(start - settled, end - settled)
  const numbers = new Float32Array(end - start)
  numbers.set(draw.dabs.subarray(start))
  numbers.set(rest.subarray(0, end - settled), settled - start)
  return numbers
}
