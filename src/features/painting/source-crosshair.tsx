import type { RefObject } from 'react'

import type { Vector } from '@/features/painting/layer-space'

const HIDDEN = 'hidden'
/** How far each arm of the crosshair reaches from its middle, in canvas pixels. */
const ARM = 9

/** Puts the crosshair where the next copy comes from. */
export function showCrosshairAt(mark: SVGGElement | null, at: Vector): void {
  if (mark === null) return
  mark.setAttribute('transform', `translate(${at.x} ${at.y})`)
  mark.classList.remove(HIDDEN)
}

export function hideCrosshair(mark: SVGGElement | null): void {
  mark?.classList.add(HIDDEN)
}

interface SourceCrosshairProps {
  /** The crosshair, which the overlay moves with the pointer itself. */
  ref: RefObject<SVGGElement | null>
}

/**
 * A crosshair, light and dark so it shows on any picture, where a clone or
 * heal copies from (decision 29 of the painting to-do). It is hidden until
 * there is a source, and the overlay moves it at each pointer move without
 * React (`showCrosshairAt`).
 */
export function SourceCrosshair({
  ref,
}: SourceCrosshairProps): React.JSX.Element {
  const arms = `M ${-ARM} 0 H ${ARM} M 0 ${-ARM} V ${ARM}`
  return (
    <g
      ref={ref}
      data-slot="source-crosshair"
      pointerEvents="none"
      className={HIDDEN}
    >
      <path
        d={arms}
        stroke="black"
        strokeWidth={3}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={arms}
        stroke="white"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}
