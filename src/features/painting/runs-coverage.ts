import type { BucketArea } from '@/features/painting/area-runs'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'

/** Adds the part of one rectangle, in the drawn pixels, that falls in each pixel of a `width` by `height` grid. */
function addRectangle(
  shares: Float32Array,
  width: number,
  height: number,
  rectangle: Box,
): void {
  const top = Math.max(0, rectangle.top)
  const bottom = Math.min(height, rectangle.bottom)
  const left = Math.max(0, rectangle.left)
  const right = Math.min(width, rectangle.right)
  if (bottom <= top || right <= left) return
  for (let row = Math.floor(top); row < Math.ceil(bottom); row += 1) {
    const down = Math.min(bottom, row + 1) - Math.max(top, row)
    if (down <= 0) continue
    for (
      let column = Math.floor(left);
      column < Math.ceil(right);
      column += 1
    ) {
      const across = Math.min(right, column + 1) - Math.max(left, column)
      if (across <= 0) continue
      const index = row * width + column
      shares[index] = (shares[index] ?? 0) + across * down
    }
  }
}

/** How much an area of layer pixels covers each pixel of `box` at `scale`, from 0 to 1: the share of each drawn pixel its runs cover. */
export function runsCoverage(
  area: BucketArea,
  scale: PaintScale,
  box: Box,
): Float32Array {
  const width = box.right - box.left
  const height = box.bottom - box.top
  const shares = new Float32Array(width * height)
  for (let index = 0; index < area.rows.length; index += 1) {
    const row = area.rows[index] ?? []
    const y = area.top + index
    const rowTop = y * scale.y - box.top
    const rowBottom = (y + 1) * scale.y - box.top
    if (rowBottom <= 0 || rowTop >= height) continue
    for (let run = 0; run < row.length; run += 2) {
      addRectangle(shares, width, height, {
        left: (row[run] ?? 0) * scale.x - box.left,
        right: (row[run + 1] ?? 0) * scale.x - box.left,
        top: rowTop,
        bottom: rowBottom,
      })
    }
  }
  return shares
}
