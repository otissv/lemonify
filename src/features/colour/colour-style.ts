import type { Rgba } from '@/features/colour/colour-value'

/** A colour as CSS. */
export function cssColour({ r, g, b, alpha }: Rgba): string {
  return `rgba(${r}, ${g}, ${b}, ${alpha})`
}

/** The checkerboard that shows what is see-through, in squares of `square` pixels. */
export function checkerboard(square: number): string {
  return `repeating-conic-gradient(#808080 0% 25%, #c0c0c0 0% 50%) 50% / ${square}px ${square}px`
}

/** A background showing a colour over the checkerboard, so its opacity shows; only the checkerboard when there is no colour. */
export function colourOverChecker(
  colour: Rgba | undefined,
  square: number,
): string {
  if (colour === undefined) return checkerboard(square)
  const fill = cssColour(colour)
  return `linear-gradient(${fill}, ${fill}), ${checkerboard(square)}`
}
