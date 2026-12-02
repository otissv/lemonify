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
  /** Each dab's middle and radii, in the picture's pixels. */
  dabs: NumbersSchema,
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
