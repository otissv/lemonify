import { z } from 'zod'

import {
  isClosedShape,
  NOT_CLOSED,
  ShapeSchema,
  shapeCorners,
  shapePath,
} from '@/features/painting/shapes'
import {
  CloneStrokeSchema,
  EraserStrokeSchema,
  FillStrokeSchema,
  HealStrokeSchema,
  PaintStrokeSchema,
  SmudgeStrokeSchema,
} from '@/features/painting/stroke'
import type { Stroke } from '@/features/painting/stroke'

const FULL_PRESSURE = 1

const withShape = { shape: ShapeSchema }
const madeLater = { id: true, clip: true, points: true } as const

/**
 * A stroke described by a shape rather than its points (decision 3 of the
 * agent painting to-do): any brush stroke's settings with the shape whose
 * outline it draws, or a fill's colour and opacity with the closed shape it
 * fills. `document step paint --shape` and the website's shape tool both give
 * one, and `shapeStroke` makes the stroke from it.
 */
export const ShapeStrokeSchema = z.discriminatedUnion('tool', [
  PaintStrokeSchema.omit(madeLater).extend(withShape),
  EraserStrokeSchema.omit(madeLater).extend(withShape),
  SmudgeStrokeSchema.omit(madeLater).extend(withShape),
  CloneStrokeSchema.omit(madeLater).extend(withShape),
  HealStrokeSchema.omit(madeLater).extend(withShape),
  FillStrokeSchema.omit({ id: true, clip: true, outline: true })
    .extend(withShape)
    .refine((given) => isClosedShape(given.shape), {
      message: NOT_CLOSED,
      path: ['shape'],
    }),
])
export type ShapeStroke = z.output<typeof ShapeStrokeSchema>

/** The stroke a shape makes: a brush stroke along its path at full pressure, or a fill of its corners; with its id and the clip it is cut to. */
export function shapeStroke(
  given: ShapeStroke,
  clip: Stroke['clip'],
  id: string,
): Stroke {
  if (given.tool === 'fill') {
    const { shape, ...fill } = given
    return { ...fill, id, clip, outline: shapeCorners(shape) }
  }
  const { shape, ...settings } = given
  const points: Array<[number, number, number]> = []
  for (const [x, y] of shapePath(shape)) points.push([x, y, FULL_PRESSURE])
  return { ...settings, id, clip, points }
}
