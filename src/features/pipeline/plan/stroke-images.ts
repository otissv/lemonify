import { strokeSourceIds } from '@/features/masks/stroke-sources'
import type { PaintStroke } from '@/features/pipeline/plan/plan-steps'

/** The strokes with the library images of each carried mask resolved to files (masks decision 16), or undefined when one is gone. */
export async function withMaskImages(
  strokes: ReadonlyArray<PaintStroke>,
  imageOf: (id: string) => Promise<{ path: string } | undefined>,
): Promise<ReadonlyArray<PaintStroke> | undefined> {
  const resolved: PaintStroke[] = []
  for (const paint of strokes) {
    const ids = strokeSourceIds(paint.stroke)
    if (ids.length === 0) {
      resolved.push(paint)
      continue
    }
    const maskImages: Record<string, string> = {}
    for (const id of ids) {
      const image = await imageOf(id)
      if (image === undefined) return undefined
      maskImages[id] = image.path
    }
    resolved.push({ ...paint, maskImages })
  }
  return resolved
}
