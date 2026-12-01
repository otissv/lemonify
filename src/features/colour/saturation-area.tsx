import { useRef } from 'react'

import type { Hsv } from '@/features/colour/colour-model'
import { PERCENT, clamp } from '@/lib/numbers'

const AREA_STEP = 0.01
const AREA_BIG_STEP = 0.1

interface AreaProps {
  hsv: Hsv
  onChange: (saturation: number, brightness: number) => void
}

/** Saturation across, brightness up: drag, or use the arrow keys (Shift for bigger steps). */
export function SaturationArea({
  hsv,
  onChange,
}: AreaProps): React.JSX.Element {
  const ref = useRef<HTMLDivElement>(null)

  function pick(event: React.PointerEvent<HTMLDivElement>): void {
    const box = ref.current?.getBoundingClientRect()
    if (!box || box.width === 0 || box.height === 0) return
    onChange(
      clamp((event.clientX - box.left) / box.width, 0, 1),
      1 - clamp((event.clientY - box.top) / box.height, 0, 1),
    )
  }

  function handlePointerDown(event: React.PointerEvent<HTMLDivElement>): void {
    event.currentTarget.setPointerCapture(event.pointerId)
    pick(event)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLDivElement>): void {
    if (event.currentTarget.hasPointerCapture(event.pointerId)) pick(event)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLDivElement>): void {
    const step = event.shiftKey ? AREA_BIG_STEP : AREA_STEP
    const moves: Record<string, [number, number] | undefined> = {
      ArrowLeft: [-step, 0],
      ArrowRight: [step, 0],
      ArrowUp: [0, step],
      ArrowDown: [0, -step],
    }
    const move = moves[event.key]
    if (!move) return
    event.preventDefault()
    onChange(clamp(hsv.s + move[0], 0, 1), clamp(hsv.v + move[1], 0, 1))
  }

  const pure = `hsl(${hsv.h}, 100%, 50%)`
  return (
    <div
      ref={ref}
      role="slider"
      tabIndex={0}
      aria-label="Saturation and brightness"
      aria-roledescription="2D slider"
      aria-valuemin={0}
      aria-valuemax={PERCENT}
      aria-valuenow={Math.round(hsv.s * PERCENT)}
      aria-valuetext={`Saturation ${Math.round(hsv.s * PERCENT)}%, brightness ${Math.round(hsv.v * PERCENT)}%`}
      className="relative h-40 w-full cursor-crosshair touch-none rounded-md border border-border focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none"
      style={{
        backgroundColor: pure,
        backgroundImage:
          'linear-gradient(to top, #000, rgba(0,0,0,0)), linear-gradient(to right, #fff, rgba(255,255,255,0))',
      }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onKeyDown={handleKeyDown}
    >
      <span
        aria-hidden="true"
        className="pointer-events-none absolute size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-white shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
        style={{
          left: `${hsv.s * PERCENT}%`,
          top: `${(1 - hsv.v) * PERCENT}%`,
        }}
      />
    </div>
  )
}
