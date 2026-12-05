import { useId } from 'react'

import type { StrokeSettings } from '@/features/painting/brush-settings'
import type { Vector } from '@/features/painting/layer-space'
import { PERCENT } from '@/lib/numbers'

/** The size, in canvas pixels, of a square of the checkerboard the eraser's stroke shows while it is drawn, as the canvas shows what is transparent. */
const ERASER_CHECK = 8
/** How much the smudge's stroke shows while it is drawn: a faint light line, since it puts no colour of its own down. */
const SMUDGE_LIVE_OPACITY = 0.35
const SMUDGE_LIVE_COLOUR = '#ffffff'

/** A stroke as its rough line shows it: where it went on the canvas, and the tool's settings it went with. */
export interface RoughStroke {
  /** The id the stroke is saved with, which its line is known by. */
  id: string
  canvasPoints: ReadonlyArray<Vector>
  settings: StrokeSettings
}

function lineTo(point: Vector): string {
  return `L${point.x} ${point.y}`
}

/** The rough line through the points: from the first to itself, so one point shows as a dot, then on to each of the others. */
function svgPath(points: ReadonlyArray<Vector>): string {
  const [first] = points
  if (first === undefined) return ''
  return `M${first.x} ${first.y} ${points.map(lineTo).join(' ')}`
}

/** Takes the rough line of a stroke on to one more point, where the overlay draws one. */
export function growRoughLine(
  drawing: SVGSVGElement | null,
  strokeId: string,
  to: Vector,
): void {
  const line = drawing?.querySelector(`path[data-stroke-id="${strokeId}"]`)
  if (line === null || line === undefined) return
  line.setAttribute('d', `${line.getAttribute('d') ?? ''} ${lineTo(to)}`)
}

interface LiveStrokesProps {
  strokes: ReadonlyArray<RoughStroke>
  scale: number
}

/** How a stroke being drawn looks: its colour for paint, a checkerboard, the look of what is see-through, for the eraser, and a faint light line for the smudge, the clone and the heal, which move colour already there. */
function liveLook(
  settings: StrokeSettings,
  checker: string,
): { stroke: string; opacity: number } {
  switch (settings.tool) {
    case 'paint':
      return { stroke: settings.colour, opacity: settings.opacity / PERCENT }
    case 'eraser':
      return { stroke: `url(#${checker})`, opacity: settings.opacity / PERCENT }
    case 'smudge':
    case 'clone':
    case 'heal':
      return { stroke: SMUDGE_LIVE_COLOUR, opacity: SMUDGE_LIVE_OPACITY }
  }
}

/** The strokes drawn but not yet in the picture, as a rough line of the brush's width, each as its tool looks. */
export function LiveStrokes({
  strokes,
  scale,
}: LiveStrokesProps): React.JSX.Element {
  const checker = `eraser-${useId().replace(/[^\w-]/g, '')}`
  return (
    <>
      <defs>
        <pattern
          id={checker}
          width={ERASER_CHECK * 2}
          height={ERASER_CHECK * 2}
          patternUnits="userSpaceOnUse"
        >
          <rect
            width={ERASER_CHECK * 2}
            height={ERASER_CHECK * 2}
            fill="#ffffff"
          />
          <rect width={ERASER_CHECK} height={ERASER_CHECK} fill="#d4d4d8" />
          <rect
            x={ERASER_CHECK}
            y={ERASER_CHECK}
            width={ERASER_CHECK}
            height={ERASER_CHECK}
            fill="#d4d4d8"
          />
        </pattern>
      </defs>
      {strokes.map((stroke) => {
        const look = liveLook(stroke.settings, checker)
        return (
          <path
            key={stroke.id}
            d={svgPath(stroke.canvasPoints)}
            data-stroke-id={stroke.id}
            fill="none"
            stroke={look.stroke}
            data-tool={stroke.settings.tool}
            strokeOpacity={look.opacity}
            strokeWidth={stroke.settings.size * scale}
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )
      })}
    </>
  )
}
