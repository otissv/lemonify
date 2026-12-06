import { z } from 'zod'

/** Numbers sent as they are, for the many a stroke has: four for each dab. */
const NumbersSchema = z.custom<Float32Array<ArrayBuffer>>(
  (value) =>
    value instanceof Float32Array && value.buffer instanceof ArrayBuffer,
  'Not numbers in an ArrayBuffer.',
)

/** Bytes sent as they are: a fill's pixels. */
const BytesSchema = z.custom<Uint8Array<ArrayBuffer>>(
  (value) => value instanceof Uint8Array && value.buffer instanceof ArrayBuffer,
  'Not bytes in an ArrayBuffer.',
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
  /** The layer's own pixels copied from the offset under the brush (`clone.ts`). */
  Clone: 'clone',
  /** Copied like a clone, then blended into the pixels round it with no seam (`heal.ts`). */
  Heal: 'heal',
  /** A stroke that covers an area (a fill, a gradient or a bucket fill), its pixels worked out once in `area-paint.ts` for the server and the engines alike, then put on as paint is. */
  Fill: 'fill',
  /** A stroke made under a selection: the stroke drawn on its own, then mixed with the picture before it by how much the selection covers each pixel (`paint-renderer.ts`). */
  Selected: 'selected',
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

const BoxSchema = z.object({
  left: WholeSchema,
  top: WholeSchema,
  right: WholeSchema,
  bottom: WholeSchema,
})

const sampled = {
  /** Copies the picture as it was before the stroke, or as the stroke paints it, dab by dab. */
  live: z.boolean(),
  /** From each pixel to the one it copies, in whole pixels. */
  offset: z.tuple([WholeSchema, WholeSchema]),
  hardness: ShareSchema,
  flow: ShareSchema,
  opacity: ShareSchema,
  /** The clip as `Dab` covers it, as for paint. */
  clip: ClipSchema,
  /** The clip as each dab of a live copy tests it. */
  liveClip: ClipSchema,
  /** The pixels the brush can change, on the painting. */
  box: BoxSchema,
  /** The stroke's dabs as `Dab` draws them, for how much it covers each pixel. */
  cover: NumbersSchema,
  /** The dabs a live copy is worked out with, one after another: middle and radii. */
  dabs: NumbersSchema,
}

export const CloneDrawSchema = z.object({
  kind: z.literal(StrokeDrawKind.Clone),
  ...sampled,
})

export const HealDrawSchema = z.object({
  kind: z.literal(StrokeDrawKind.Heal),
  ...sampled,
  /** The pixels the solve works over: the box with a margin, on the painting. */
  area: BoxSchema,
  /** How many pixels each way one pixel of the solve stands for (`healSolveStep`). */
  step: WholeSchema.positive(),
})

export const FillDrawSchema = z.object({
  kind: z.literal(StrokeDrawKind.Fill),
  opacity: ShareSchema,
  /** Takes the picture away where it covers, as the eraser does, rather than laying colour on it: a clear. */
  erase: z.boolean(),
  /** The stroke over the whole picture it is drawn on, as `areaPixels` gives it: RGBA rows, premultiplied, before the opacity. */
  pixels: BytesSchema,
})

/** A stroke as it is drawn with no selection. */
const PlainDrawSchema = z.discriminatedUnion('kind', [
  LayDrawSchema,
  SmudgeDrawSchema,
  CloneDrawSchema,
  HealDrawSchema,
  FillDrawSchema,
])

export const SelectedDrawSchema = z.object({
  kind: z.literal(StrokeDrawKind.Selected),
  inner: PlainDrawSchema,
  /** How much the selection covers each pixel of the picture, 0 to 255, in rows (`selectionCoverage`). */
  mask: BytesSchema,
})

/** One stroke as the engine draws it on a picture, in that picture's pixels. */
export const StrokeDrawSchema = z.discriminatedUnion('kind', [
  LayDrawSchema,
  SmudgeDrawSchema,
  CloneDrawSchema,
  HealDrawSchema,
  FillDrawSchema,
  SelectedDrawSchema,
])

export type LayDraw = z.infer<typeof LayDrawSchema>
export type SmudgeDraw = z.infer<typeof SmudgeDrawSchema>
export type CloneDraw = z.infer<typeof CloneDrawSchema>
export type HealDraw = z.infer<typeof HealDrawSchema>
export type FillDraw = z.infer<typeof FillDrawSchema>
export type PlainDraw = z.infer<typeof PlainDrawSchema>
export type SelectedDraw = z.infer<typeof SelectedDrawSchema>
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
