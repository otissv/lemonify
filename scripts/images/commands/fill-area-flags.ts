import { readFile, stat } from 'node:fs/promises'
import path from 'node:path'

import { AreaRectangleSchema } from '../../../src/features/ai/object-area.ts'
import type { AreaRectangle } from '../../../src/features/ai/object-area.ts'
import { ImageOptionsError } from '../../../src/lib/images/errors.ts'
import { parseWithSchema } from '../../../src/lib/images/validation.ts'
import { ValidationError } from '../../../src/server/errors.ts'

/**
 * The area Object removal and generative fill work on, as the command line
 * gives it (AI tools decisions 18 and 104): rectangles from --rect and an
 * area image from --area, in the pixel layer's own pixels.
 */
const NUMBER = String.raw`-?\d+(?:\.\d+)?`
const RECTANGLE = new RegExp(
  `^(${NUMBER}),(${NUMBER}),(${NUMBER}),(${NUMBER})$`,
)

/** The rectangles to fill, from --rect, in the layer's own pixels (AI tools decision 18). */
export function rectanglesFromFlags(
  texts: ReadonlyArray<string>,
): AreaRectangle[] {
  const rectangles: AreaRectangle[] = []
  for (const text of texts) {
    const match = RECTANGLE.exec(text)
    if (match === null)
      throw new ImageOptionsError([
        `"${text}" is not a rectangle: give it as left,top,width,height in the layer's own pixels.`,
      ])
    rectangles.push(
      parseWithSchema(AreaRectangleSchema, {
        left: Number(match[1]),
        top: Number(match[2]),
        width: Number(match[3]),
        height: Number(match[4]),
      }),
    )
  }
  return rectangles
}

/** The area image from --area, read; undefined when none is given. */
export async function areaImage(
  file: string | undefined,
): Promise<Uint8Array | undefined> {
  if (file === undefined) return undefined
  const resolved = path.resolve(file)
  const info = await stat(resolved).catch(() => undefined)
  if (info === undefined || !info.isFile())
    throw new ValidationError('That area image does not exist.')
  return new Uint8Array(await readFile(resolved))
}
