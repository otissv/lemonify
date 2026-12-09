/**
 * How much of each pixel one dab covers, on the CPU, as the engines' `Dab`
 * shader and cairo work it out (masks decision 23): the dab's circle,
 * flattened as cairo flattens a small one, cut by the stroke's clip.
 */
export const CHANNELS = 4
export const ALPHA = 3
export const LEVELS = 255
/** Rows cairo's rasteriser samples in each pixel, as `Dab` takes them. */
export const ROWS = 15
/** Samples each way in a pixel the clip's edge crosses, as `Dab` takes them. */
export const GRID = 16
/** Cairo's tolerance for flattening a curve, squared, in pixels. */
export const TOLERANCE_SQUARED = 0.01
/** The control points of a quarter of librsvg's circle, as a share of the radius. */
export const ARC = 0.5522847498
export const MOST_HALVINGS = 4
export const MOST_EDGES = 64
/** Past this radius a dab is measured as its ellipse, not flattened. */
export const FLAT_RADIUS = 4
/** How far past its radii a dab's quad reaches, as `Dab`'s vertex shader draws it. */
export const QUAD_MARGIN = 2

export type Point = readonly [number, number]

export function nearestLevel(value: number): number {
  return (
    Math.min(LEVELS, Math.max(0, Math.floor(value * LEVELS + 0.5))) / LEVELS
  )
}

export function lowerLevel(value: number): number {
  return Math.min(1, Math.max(0, Math.floor(value * LEVELS + 0.001) / LEVELS))
}

export function turned(quarter: number, x: number, y: number): Point {
  if (quarter === 1) return [-y, x]
  if (quarter === 2) return [-x, -y]
  if (quarter === 3) return [y, -x]
  return [x, y]
}

export function mix(a: Point, b: Point, t: number): Point {
  return [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t]
}

/** The blossom of a quarter of the circle's cubic, as `Dab` works it out. */
export function blossom(
  quarter: number,
  u: number,
  v: number,
  w: number,
  radii: Point,
): Point {
  const at = (x: number, y: number): Point => {
    const [tx, ty] = turned(quarter, x, y)
    return [tx * radii[0], ty * radii[1]]
  }
  const p0 = at(1, 0)
  const p1 = at(1, ARC)
  const p2 = at(ARC, 1)
  const p3 = at(0, 1)
  const a = mix(p0, p1, u)
  const b = mix(p1, p2, u)
  const c = mix(p2, p3, u)
  return mix(mix(a, b, v), mix(b, c, v), w)
}

export function dot(a: Point, b: Point): number {
  return a[0] * b[0] + a[1] * b[1]
}

export function minus(a: Point, b: Point): Point {
  return [a[0] - b[0], a[1] - b[1]]
}

export function strayingSquared(
  quarter: number,
  start: number,
  end: number,
  radii: Point,
): number {
  const a = blossom(quarter, start, start, start, radii)
  let b = minus(blossom(quarter, start, start, end, radii), a)
  let c = minus(blossom(quarter, start, end, end, radii), a)
  const d = minus(blossom(quarter, end, end, end, radii), a)
  const v = dot(d, d)
  if (v > 0) {
    const ub = dot(b, d)
    if (ub >= v) b = minus(b, d)
    else if (ub > 0) b = minus(b, [(ub / v) * d[0], (ub / v) * d[1]])
    const uc = dot(c, d)
    if (uc >= v) c = minus(c, d)
    else if (uc > 0) c = minus(c, [(uc / v) * d[0], (uc / v) * d[1]])
  }
  return Math.max(dot(b, b), dot(c, c))
}

/** The corners of a small dab's circle as cairo flattens it, or none when it needs more than `Dab` draws. */
export function flatCorners(radii: Point): Point[] {
  const corners: Point[] = []
  for (let quarter = 0; quarter < 4; quarter += 1) {
    let start = 0
    while (start < 1) {
      let end = 1
      let halvings = 0
      while (strayingSquared(quarter, start, end, radii) >= TOLERANCE_SQUARED) {
        if (halvings === MOST_HALVINGS) return []
        end = start + (end - start) * 0.5
        halvings += 1
      }
      if (corners.length === MOST_EDGES) return []
      corners.push(blossom(quarter, start, start, start, radii))
      start = end
    }
  }
  return corners
}

export function rowCover(
  corners: ReadonlyArray<Point>,
  y: number,
  left: number,
): number {
  let lowest = Number.POSITIVE_INFINITY
  let highest = Number.NEGATIVE_INFINITY
  for (let index = 0; index < corners.length; index += 1) {
    const a = corners[index] ?? [0, 0]
    const b = corners[(index + 1) % corners.length] ?? [0, 0]
    if ((a[1] <= y && b[1] > y) || (b[1] <= y && a[1] > y)) {
      const x = a[0] + ((y - a[1]) / (b[1] - a[1])) * (b[0] - a[0])
      lowest = Math.min(lowest, x)
      highest = Math.max(highest, x)
    }
  }
  if (highest < lowest) return 0
  return Math.min(
    1,
    Math.max(0, Math.min(highest, left + 1) - Math.max(lowest, left)),
  )
}

/** A dab placed for drawing: its middle and radii, and its circle flattened when it is small. */
export interface PlacedDab {
  x: number
  y: number
  rx: number
  ry: number
  corners: ReadonlyArray<Point>
}

/** How much of the pixel whose middle is `hx`, `hy` the dab covers, as `Dab`'s `ellipseCover`. */
export function ellipseCover(hx: number, hy: number, dab: PlacedDab): number {
  const spread = Math.hypot((hx - dab.x) / dab.rx, (hy - dab.y) / dab.ry)
  const shortest = Math.min(dab.rx, dab.ry)
  if ((spread - 1) * shortest > 1) return 0
  if ((1 - spread) * shortest > 1) return 1
  const left = hx - 0.5 - dab.x
  let covered = 0
  for (let row = 0; row < ROWS; row += 1) {
    const y = hy - 0.5 + (row + 0.5) / ROWS - dab.y
    if (dab.corners.length > 0) {
      covered += rowCover(dab.corners, y, left)
      continue
    }
    const across = y / dab.ry
    if (Math.abs(across) >= 1) continue
    const reach = dab.rx * Math.sqrt(1 - across * across)
    covered += Math.min(
      1,
      Math.max(0, Math.min(reach, left + 1) - Math.max(-reach, left)),
    )
  }
  return covered / ROWS
}

export function clipCorners(clip: ReadonlyArray<number>): Point[] {
  const corners: Point[] = []
  for (let index = 0; index < 4; index += 1)
    corners.push([clip[index * 2] ?? 0, clip[index * 2 + 1] ?? 0])
  return corners
}

export function insideClip(
  x: number,
  y: number,
  corners: ReadonlyArray<Point>,
): boolean {
  let winding = 0
  for (let index = 0; index < 4; index += 1) {
    const a = corners[index] ?? [0, 0]
    const b = corners[(index + 1) % 4] ?? [0, 0]
    const side = (b[0] - a[0]) * (y - a[1]) - (x - a[0]) * (b[1] - a[1])
    if (a[1] <= y) {
      if (b[1] > y && side > 0) winding += 1
    } else if (b[1] <= y && side < 0) winding -= 1
  }
  return winding !== 0
}

export function edgeDistance(x: number, y: number, a: Point, b: Point): number {
  const ex = b[0] - a[0]
  const ey = b[1] - a[1]
  const lengthSquared = ex * ex + ey * ey
  if (lengthSquared <= 0) return Math.hypot(x - a[0], y - a[1])
  const along = Math.min(
    1,
    Math.max(0, ((x - a[0]) * ex + (y - a[1]) * ey) / lengthSquared),
  )
  return Math.hypot(x - (a[0] + ex * along), y - (a[1] + ey * along))
}

/** How much of the pixel the stroke's clip covers, as `Dab`'s `clipCover`. */
export function clipCover(
  hx: number,
  hy: number,
  corners: ReadonlyArray<Point>,
): number {
  let nearest = Number.POSITIVE_INFINITY
  for (let index = 0; index < 4; index += 1)
    nearest = Math.min(
      nearest,
      edgeDistance(
        hx,
        hy,
        corners[index] ?? [0, 0],
        corners[(index + 1) % 4] ?? [0, 0],
      ),
    )
  if (nearest > 1) return insideClip(hx, hy, corners) ? 1 : 0
  let inside = 0
  for (let row = 0; row < GRID; row += 1)
    for (let column = 0; column < GRID; column += 1)
      if (
        insideClip(
          hx - 0.5 + (column + 0.5) / GRID,
          hy - 0.5 + (row + 0.5) / GRID,
          corners,
        )
      )
        inside += 1
  return inside / (GRID * GRID)
}

export function brushFalloff(spread: number, hardness: number): number {
  if (hardness >= 1 || spread <= hardness) return 1
  if (spread >= 1) return 0
  return 1 - (spread - hardness) / (1 - hardness)
}
