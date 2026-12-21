import { z } from 'zod'

/** How far, in layer pixels, a stroke's points may go from the layer's origin: the canvas size limit, with room for a layer moved off it. */
export const MAX_STROKE_COORDINATE = 1_000_000
/** The most corners a fill's outline may have: enough for a large ellipse drawn smooth. */
export const MAX_FILL_CORNERS = 4096

/** A place along one side in the layer's own coordinates. */
export const CoordinateSchema = z
  .number()
  .min(-MAX_STROKE_COORDINATE)
  .max(MAX_STROKE_COORDINATE)

/** A point in the layer's own coordinates. */
export const PlaceSchema = z.tuple([CoordinateSchema, CoordinateSchema])
