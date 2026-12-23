/**
 * A place between two others in a list kept in order by a number, or null when
 * the numbers are too close for one, so the list has to be numbered again. A
 * side left out is an end of the list.
 */
export function roomBetween(
  before: number | undefined,
  after: number | undefined,
): number | null {
  if (before === undefined) return after === undefined ? 0 : after - 1
  if (after === undefined) return before + 1
  const middle = before + (after - before) / 2
  return middle > before && middle < after ? middle : null
}
