import type { RefObject } from 'react'

import type { Vector } from '@/features/painting/layer-space'

/** The class that hides the ring, which the overlay takes off and puts back itself. */
const HIDDEN = 'hidden'

/** Puts the brush's ring where the pointer is. */
export function showCursorAt(ring: SVGGElement | null, at: Vector): void {
  if (ring === null) return
  ring.setAttribute('transform', `translate(${at.x} ${at.y})`)
  ring.classList.remove(HIDDEN)
}

export function hideCursor(ring: SVGGElement | null): void {
  ring?.classList.add(HIDDEN)
}

interface BrushCursorProps {
  /** The ring, which the overlay moves with the pointer itself. */
  ref: RefObject<SVGGElement | null>
  radius: number
}

/**
 * A ring the size of the brush, light and dark so it shows on any picture.
 * It is hidden until the pointer is over the canvas, and the overlay moves
 * it there at each pointer move without React (`showCursorAt`).
 */
export function BrushCursor({
  ref,
  radius,
}: BrushCursorProps): React.JSX.Element {
  return (
    <g
      ref={ref}
      data-slot="brush-cursor"
      pointerEvents="none"
      className={HIDDEN}
    >
      <circle
        r={radius}
        fill="none"
        stroke="black"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      <circle
        r={radius}
        fill="none"
        stroke="white"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}
