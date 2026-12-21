import { BYTE_MAX } from '@/lib/numbers'

export const RED = 0
export const GREEN = 1
export const BLUE = 2
export const ALPHA = 3

export type Corner = readonly [number, number]

/** Whether a polygon turns the same way at every corner, so a box with every corner inside it is wholly inside it. */
export function isConvex(polygon: ReadonlyArray<Corner>): boolean {
  let sign = 0
  for (let index = 0; index < polygon.length; index += 1) {
    const [ax, ay] = polygon[index] ?? [0, 0]
    const [bx, by] = polygon[(index + 1) % polygon.length] ?? [0, 0]
    const [cx, cy] = polygon[(index + 2) % polygon.length] ?? [0, 0]
    const turn = Math.sign((bx - ax) * (cy - by) - (by - ay) * (cx - bx))
    if (turn === 0) continue
    if (sign === 0) sign = turn
    else if (turn !== sign) return false
  }
  return sign !== 0
}

/** Whether a point is inside a polygon, by counting the edges a ray from it crosses. */
export function inside(
  x: number,
  y: number,
  polygon: ReadonlyArray<Corner>,
): boolean {
  let crossings = false
  for (
    let index = 0, last = polygon.length - 1;
    index < polygon.length;
    last = index, index += 1
  ) {
    const [ax, ay] = polygon[index] ?? [0, 0]
    const [bx, by] = polygon[last] ?? [0, 0]
    if (ay > y !== by > y && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) {
      crossings = !crossings
    }
  }
  return crossings
}

/** How much a dab acts at a squared distance from its middle, as a share of its radius: fully inside the hard part, fading to nothing at the edge. */
export function falloff(squared: number, hard: number): number {
  if (squared >= 1) return 0
  if (squared <= hard * hard) return 1
  return (1 - Math.sqrt(squared)) / (1 - hard)
}

/** A colour channel rounded to a byte, as every pixel of a layer is kept. */
export function byte(value: number): number {
  return value <= 0 ? 0 : value >= BYTE_MAX ? BYTE_MAX : Math.round(value)
}
