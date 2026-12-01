/** Degrees in a whole turn. */
export const FULL_TURN = 360

const HALF_TURN = 180

/** Whether turning by `degrees` leaves a picture as it was. */
export function isWholeTurn(degrees: number): boolean {
  return degrees % FULL_TURN === 0
}

/** `degrees` in radians. */
export function radians(degrees: number): number {
  return (degrees * Math.PI) / HALF_TURN
}

/** A point turned by `degrees` about the origin, clockwise on screen, as Sharp turns a picture. */
export function turnPoint(
  point: { x: number; y: number },
  degrees: number,
): { x: number; y: number } {
  if (isWholeTurn(degrees)) return { x: point.x, y: point.y }
  const angle = radians(degrees)
  const cos = Math.cos(angle)
  const sin = Math.sin(angle)
  return {
    x: point.x * cos - point.y * sin,
    y: point.x * sin + point.y * cos,
  }
}
