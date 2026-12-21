import { z } from 'zod'

/** The most points one Click to select takes; SAM 2 is trained on a handful, and more only slows each click. */
export const MAX_CLICK_POINTS = 32

/** A layer's own coordinates may be negative where its pixels reach left of or above its image; the core checks each lies on them. */
const coordinate = z.number().finite()
const length = z.number().finite().positive()

/** A click on the picture, in the pixel layer's own pixels: on the object to add it, or on what to leave out (AI tools decision 15). */
export const ClickPointSchema = z.strictObject({
  x: coordinate,
  y: coordinate,
  /** True adds what lies under the point, false leaves it out (Alt-click on the website, --exclude on the CLI). */
  include: z.boolean(),
})
export type ClickPoint = z.output<typeof ClickPointSchema>

/** A box dragged around the object, in the pixel layer's own pixels. */
export const ClickBoxSchema = z.strictObject({
  left: coordinate,
  top: coordinate,
  width: length,
  height: length,
})
export type ClickBox = z.output<typeof ClickBoxSchema>

export const NOTHING_TO_SELECT =
  'Click on the object to select, or drag a box around it.'

/**
 * What Click to select is asked to select (AI tools decision 15): points
 * that add or leave out, and a box, which can be combined. At least one point
 * that adds, or a box, says where the object is.
 */
export const ClickPromptSchema = z
  .strictObject({
    points: z
      .array(ClickPointSchema)
      .max(
        MAX_CLICK_POINTS,
        `Click to select takes at most ${MAX_CLICK_POINTS} points.`,
      )
      .default([]),
    box: ClickBoxSchema.optional(),
  })
  .refine(
    (prompt) =>
      prompt.box !== undefined || prompt.points.some((point) => point.include),
    { message: NOTHING_TO_SELECT, path: ['points'] },
  )
export type ClickPrompt = z.output<typeof ClickPromptSchema>

/** Whether every point and the whole box lie on a picture of this size, from its top left corner. */
export function promptFits(
  prompt: ClickPrompt,
  width: number,
  height: number,
): boolean {
  for (const point of prompt.points)
    if (point.x < 0 || point.y < 0 || point.x > width || point.y > height)
      return false
  const { box } = prompt
  if (box === undefined) return true
  return (
    box.left >= 0 &&
    box.top >= 0 &&
    box.left + box.width <= width &&
    box.top + box.height <= height
  )
}

/**
 * The prompt moved by `by`, as from a layer's own coordinates, where the
 * website and the CLI give clicks, to its pixels, which may start away from
 * the layer's top left corner.
 */
export function shiftedPrompt(
  prompt: ClickPrompt,
  by: { x: number; y: number },
): ClickPrompt {
  const points: ClickPoint[] = []
  for (const point of prompt.points)
    points.push({ ...point, x: point.x + by.x, y: point.y + by.y })
  const { box } = prompt
  return box === undefined
    ? { points }
    : { points, box: { ...box, left: box.left + by.x, top: box.top + by.y } }
}
