import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'

import { pictureSourceId } from '@/features/documents/picture-source'
import { paintMaskStroke } from '@/features/masks/mask-actions'
import { useMaskSpace } from '@/features/masks/use-mask-space'
import { useOverlay } from '@/features/overlay/overlay-context'
import {
  BrushCursor,
  hideCursor,
  showCursorAt,
} from '@/features/painting/brush-cursor'
import type { StrokeSettings } from '@/features/painting/brush-settings'
import type { Vector } from '@/features/painting/layer-space'
import { LiveStrokes, growRoughLine } from '@/features/painting/rough-strokes'
import type { RoughStroke } from '@/features/painting/rough-strokes'
import {
  StrokeDraft,
  pointerPressure,
  strokePoint,
} from '@/features/painting/stroke-builder'
import type { MaskTarget } from '@/features/layer-tools/layer-target'
import { useEngineStrokes } from '@/features/painting/use-engine-strokes'
import { LiveStrokeOn } from '@/features/pipeline/plan/live-stroke'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'
import { usePreview } from '@/features/pipeline/use-preview'

/** How far an arrow key moves where the keyboard paints, in canvas pixels, and with Shift held. */
const KEY_STEP = 1
const KEY_STEP_FAR = 10
/** The pressure of a point the keyboard paints. */
const FULL_PRESSURE = 1
const KEY_ARROWS: Readonly<Record<string, Vector>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

/** A stroke on a mask being drawn, or drawn and waiting for the picture that has it. */
interface DrawnMaskStroke extends RoughStroke {
  canvasPoints: Vector[]
  draft: StrokeDraft
  /** The stroke on the mask as it will be saved, for the engine to draw. */
  live: LiveStroke
}

/** Quick Mask's strokes show on the selection's edge, which the engine does not draw. */
const NOT_DRAWN: ReadonlyArray<DrawnMaskStroke> = []

interface MaskStrokeOverlayProps {
  documentId: string
  /** What is painted: a step's mask, a mask layer's, or the selection in Quick Mask. */
  target: MaskTarget
  /** The brush's settings, painting one grey. */
  settings: Extract<StrokeSettings, { tool: 'paint' }>
  label: string
  description: string
}

/**
 * The brush or the eraser on a mask (masks decisions 6 and 10, painting
 * decision 26): a stroke runs from the pen going down to it lifting, in the
 * mask's own coordinates, and is saved then as one change on the mask's
 * painting; Escape drops it first. At the keyboard, the arrow keys move the
 * point it paints at, and holding Space paints from there as it moves. The
 * engine draws the picture through the mask with the stroke as it grows
 * (masks decision 23); where it cannot, and in Quick Mask, a rough line shows
 * until the picture or the selection with it comes back.
 */
export function MaskStrokeOverlay({
  documentId,
  target,
  settings,
  label,
  description,
}: MaskStrokeOverlayProps): React.JSX.Element | null {
  const client = useQueryClient()
  const space = useMaskSpace(documentId, target)
  const { size } = useOverlay()
  const preview = usePreview(documentId)
  const [live, setLive] = useState<ReadonlyArray<DrawnMaskStroke>>([])
  const drawing = useRef<DrawnMaskStroke | undefined>(undefined)
  const roughLines = useRef<SVGSVGElement>(null)
  const cursor = useRef<SVGGElement>(null)
  const drawsOnPicture = target.of !== 'selection'
  const engine = useEngineStrokes(
    documentId,
    drawsOnPicture ? live : NOT_DRAWN,
    setLive,
  )
  /** Where the keyboard paints, moved with the arrow keys; the middle of the canvas until it moves. */
  const [keyPoint, setKeyPoint] = useState<Vector>()
  const pictureId =
    preview?.picture === undefined
      ? undefined
      : pictureSourceId(preview.picture)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new picture has the strokes in it, so the rough ones go
  useEffect(() => {
    if (drawing.current === undefined) setLive([])
  }, [pictureId])

  const cancel = useCallback((): void => {
    if (drawing.current === undefined) return
    drawing.current = undefined
    setLive((current) => current.slice(0, -1))
  }, [])

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && drawing.current !== undefined) {
        event.stopPropagation()
        cancel()
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [cancel])

  if (space === undefined) return null
  const { frame, canvas } = space

  const point = keyPoint ?? { x: canvas.width / 2, y: canvas.height / 2 }

  function canvasPointOf(event: React.PointerEvent<HTMLElement>): Vector {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: ((event.clientX - rect.left) / rect.width) * canvas.width,
      y: ((event.clientY - rect.top) / rect.height) * canvas.height,
    }
  }

  function addPoint(
    stroke: DrawnMaskStroke,
    at: Vector,
    pressure: number,
  ): boolean {
    const added = stroke.draft.add(strokePoint(at, pressure, frame))
    if (!added) return false
    stroke.canvasPoints.push(at)
    stroke.live = liveOf(stroke)
    return true
  }

  function liveOf(stroke: Omit<DrawnMaskStroke, 'live'>): LiveStroke {
    return {
      stepId: target.step.id,
      on: LiveStrokeOn.Mask,
      stroke: stroke.draft.saved(canvas, frame),
      revision: stroke.draft.length,
    }
  }

  function grow(stroke: DrawnMaskStroke, at: Vector): void {
    growRoughLine(roughLines.current, stroke.id, at)
    engine.changed()
  }

  function start(at: Vector, pressure: number): void {
    const id = crypto.randomUUID()
    const draft = new StrokeDraft(id, settings)
    const rough = { id, canvasPoints: [], settings, draft }
    const stroke: DrawnMaskStroke = { ...rough, live: liveOf(rough) }
    addPoint(stroke, at, pressure)
    drawing.current = stroke
    setLive((current) => [...current, stroke])
  }

  function finish(): void {
    const stroke = drawing.current
    if (stroke === undefined) return
    drawing.current = undefined
    void paintMaskStroke(
      client,
      documentId,
      target,
      stroke.draft.finished(canvas, frame),
    ).then((saved) => {
      // A selection's edge shows the stroke once it is saved; a mask's picture does once it is drawn.
      if (!saved || target.of === 'selection')
        setLive((current) => current.filter(({ id }) => id !== stroke.id))
    })
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    start(canvasPointOf(event), pointerPressure(event, settings))
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    const arrow = KEY_ARROWS[event.key]
    if (arrow !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      const step = event.shiftKey ? KEY_STEP_FAR : KEY_STEP
      const moved = {
        x: Math.min(canvas.width, Math.max(0, point.x + arrow.x * step)),
        y: Math.min(canvas.height, Math.max(0, point.y + arrow.y * step)),
      }
      setKeyPoint(moved)
      showCursorAt(cursor.current, moved)
      const stroke = drawing.current
      if (stroke !== undefined && addPoint(stroke, moved, FULL_PRESSURE))
        grow(stroke, moved)
      return
    }
    if (event.key !== ' ' || event.repeat) return
    event.preventDefault()
    event.stopPropagation()
    showCursorAt(cursor.current, point)
    if (drawing.current === undefined) start(point, FULL_PRESSURE)
  }

  function handleKeyUp(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key !== ' ') return
    event.preventDefault()
    event.stopPropagation()
    finish()
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    const at = canvasPointOf(event)
    showCursorAt(cursor.current, at)
    const stroke = drawing.current
    if (stroke === undefined) return
    event.stopPropagation()
    if (addPoint(stroke, at, pointerPressure(event, settings))) grow(stroke, at)
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (drawing.current === undefined) return
    event.stopPropagation()
    finish()
  }

  function handlePointerLeave(): void {
    hideCursor(cursor.current)
  }

  const scale = (frame.scale.x + frame.scale.y) / 2
  return (
    <div
      role="application"
      aria-label={label}
      aria-description={description}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the overlay is a drawing surface with its own keys
      tabIndex={0}
      data-slot="mask-paint-overlay"
      className="pointer-events-auto absolute inset-0 touch-none outline-none"
      style={{ cursor: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancel}
      onPointerLeave={handlePointerLeave}
      onKeyDown={handleKeyDown}
      onKeyUp={handleKeyUp}
    >
      <svg
        ref={roughLines}
        aria-hidden="true"
        className="absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${canvas.width} ${canvas.height}`}
        preserveAspectRatio="none"
        width={size.width}
        height={size.height}
      >
        {drawsOnPicture && engine.draws ? null : (
          <LiveStrokes strokes={live} scale={scale} />
        )}
        <BrushCursor ref={cursor} radius={(settings.size / 2) * scale} />
      </svg>
    </div>
  )
}
