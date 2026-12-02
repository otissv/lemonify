import { useCallback, useEffect, useId, useMemo, useRef, useState } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import { useOverlay } from '@/features/overlay/overlay-context'
import type { StrokeSettings } from '@/features/painting/brush-settings'
import { layerFrame } from '@/features/painting/layer-space'
import type { LayerFrame, Vector } from '@/features/painting/layer-space'
import { paintStroke } from '@/features/painting/painting-actions'
import type { StrokePoint } from '@/features/painting/stroke'
import { MAX_STROKE_POINTS } from '@/features/painting/stroke'
import {
  finishedStroke,
  pointerPressure,
  strokePoint,
} from '@/features/painting/stroke-builder'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { isImageLayer } from '@/features/pipeline/layer-kinds'
import type { ImageLayerStep } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { usePreview } from '@/features/pipeline/use-preview'
import { PERCENT } from '@/lib/numbers'
import { pictureSourceId } from '@/features/documents/picture-source'
import { savedStroke } from '@/features/painting/stroke-digest'
import type { Stroke } from '@/features/painting/stroke'
import { useEngineStrokes } from '@/features/painting/use-engine-strokes'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'
import { useUiStore } from '@/store/ui-store'

/** The size, in canvas pixels, of a square of the checkerboard the eraser's stroke shows while it is drawn, as the canvas shows what is transparent. */
const ERASER_CHECK = 8
/** How much the smudge's stroke shows while it is drawn: a faint light line, since it puts no colour of its own down. */
const SMUDGE_LIVE_OPACITY = 0.35
const SMUDGE_LIVE_COLOUR = '#ffffff'

/** A stroke being drawn, or drawn and waiting for the picture that has it: where it went on the canvas, the tool's settings it went with, and the stroke as it will be saved. */
interface DrawnStroke {
  /** The id the stroke is saved with. */
  id: string
  canvasPoints: Vector[]
  points: StrokePoint[]
  settings: StrokeSettings
  /** The stroke on its layer as it will be saved, for the engine to draw. */
  live: LiveStroke
}

/** A stroke as the pointer has drawn it so far. */
type Rough = Omit<DrawnStroke, 'live'>

function svgPath(points: ReadonlyArray<Vector>): string {
  const [first, ...rest] = points
  if (first === undefined) return ''
  const moves = rest.map((point) => `L${point.x} ${point.y}`)
  return `M${first.x} ${first.y} ${rest.length === 0 ? `L${first.x} ${first.y}` : moves.join(' ')}`
}

interface LiveStrokesProps {
  strokes: ReadonlyArray<DrawnStroke>
  scale: number
}

/** How a stroke being drawn looks: its colour for paint, a checkerboard, the look of what is see-through, for the eraser, and a faint light line for the smudge. */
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
      return { stroke: SMUDGE_LIVE_COLOUR, opacity: SMUDGE_LIVE_OPACITY }
  }
}

/** The strokes drawn but not yet in the picture, as a rough line of the brush's width, each as its tool looks. */
function LiveStrokes({ strokes, scale }: LiveStrokesProps): React.JSX.Element {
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

interface BrushCursorProps {
  at: Vector | undefined
  radius: number
}

/** A ring the size of the brush where the pointer is, light and dark so it shows on any picture. */
function BrushCursor({
  at,
  radius,
}: BrushCursorProps): React.JSX.Element | null {
  if (at === undefined) return null
  return (
    <g pointerEvents="none">
      <circle
        cx={at.x}
        cy={at.y}
        r={radius}
        fill="none"
        stroke="black"
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={at.x}
        cy={at.y}
        r={radius}
        fill="none"
        stroke="white"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
    </g>
  )
}

/** The frame of the layer being painted: where its image is, or undefined when its image is not known. */
function useLayerFrame(
  documentId: string,
  layer: ImageLayerStep | undefined,
): { frame: LayerFrame; canvas: Size } | undefined {
  const preview = usePreview(documentId)
  if (preview === undefined || layer === undefined) return undefined
  const canvas = preview.pipeline.canvas
  const image =
    layer.sourceId === undefined
      ? undefined
      : preview.document.sources.find(({ id }) => id === layer.sourceId)
  if (layer.sourceId !== undefined && image === undefined) return undefined
  return { frame: layerFrame(canvas, image, layerSettingsOf(layer)), canvas }
}

interface StrokeOverlayProps extends LayerToolOverlayProps {
  /** The tool's settings, with the kind of stroke it makes. */
  settings: StrokeSettings
  /** What the drawing surface is called, for assistive technology. */
  label: string
  /** How to use the surface. */
  description: string
}

/**
 * A stroke tool on the canvas (decisions 18 and 26 of the painting to-do): a
 * stroke runs from the pen going down to it lifting and is saved then, as
 * one change on the selected image layer's painting; Escape drops it first.
 * The picture is taken
 * to be the canvas the layer is drawn on, so a point is placed by its share
 * of the picture. It knows nothing of the tool beyond the settings it is given.
 */
function StrokeOverlay({
  documentId,
  step,
  settings,
  label,
  description,
}: StrokeOverlayProps): React.JSX.Element | null {
  const layer = isImageLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  const { size } = useOverlay()
  const preview = usePreview(documentId)
  const [live, setLive] = useState<ReadonlyArray<DrawnStroke>>([])
  const [hover, setHover] = useState<Vector | undefined>(undefined)
  const drawing = useRef<DrawnStroke | undefined>(undefined)
  const engineDraws = useEngineStrokes(documentId, live, setLive)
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

  if (layer === undefined || placed === undefined) return null
  const { frame, canvas } = placed
  const stepId = layer.id

  function shareOf(event: React.PointerEvent<HTMLElement>): Vector {
    const rect = event.currentTarget.getBoundingClientRect()
    return {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    }
  }

  function canvasPointOf(share: Vector): Vector {
    return { x: share.x * canvas.width, y: share.y * canvas.height }
  }

  function finished(stroke: Rough): Stroke {
    return finishedStroke({
      id: stroke.id,
      settings: stroke.settings,
      points: stroke.points,
      canvas,
      frame,
    })
  }

  function liveOf(stroke: Rough): LiveStroke {
    return {
      stepId,
      stroke: savedStroke(finished(stroke)),
      revision: stroke.points.length,
    }
  }

  function addPoint(
    stroke: Rough,
    event: React.PointerEvent<HTMLElement>,
  ): boolean {
    if (stroke.points.length >= MAX_STROKE_POINTS * 2) return false
    const at = canvasPointOf(shareOf(event))
    stroke.canvasPoints.push(at)
    stroke.points.push(
      strokePoint(at, pointerPressure(event, stroke.settings), frame),
    )
    return true
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const rough: Rough = {
      id: crypto.randomUUID(),
      canvasPoints: [],
      points: [],
      settings,
    }
    addPoint(rough, event)
    const stroke: DrawnStroke = { ...rough, live: liveOf(rough) }
    drawing.current = stroke
    setLive((current) => [...current, stroke])
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    setHover(canvasPointOf(shareOf(event)))
    const stroke = drawing.current
    if (stroke === undefined) return
    event.stopPropagation()
    if (!addPoint(stroke, event)) return
    stroke.live = liveOf(stroke)
    setLive((current) => [...current.slice(0, -1), { ...stroke }])
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    const stroke = drawing.current
    if (stroke === undefined) return
    event.stopPropagation()
    drawing.current = undefined
    void paintStroke(documentId, stepId, finished(stroke)).then((saved) => {
      if (!saved)
        setLive((current) => current.filter(({ id }) => id !== stroke.id))
    })
  }

  function handlePointerLeave(): void {
    setHover(undefined)
  }

  const scale = (frame.scale.x + frame.scale.y) / 2
  return (
    <div
      role="application"
      aria-label={label}
      aria-description={description}
      data-slot="paint-overlay"
      className="pointer-events-auto absolute inset-0 touch-none"
      style={{ cursor: 'none' }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={cancel}
      onPointerLeave={handlePointerLeave}
    >
      <svg
        aria-hidden="true"
        className="absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${canvas.width} ${canvas.height}`}
        preserveAspectRatio="none"
        width={size.width}
        height={size.height}
      >
        {engineDraws ? null : <LiveStrokes strokes={live} scale={scale} />}
        <BrushCursor at={hover} radius={(settings.size / 2) * scale} />
      </svg>
    </div>
  )
}

/** The brush on the canvas: paints in its colour. */
export function BrushOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const brush = useUiStore((state) => state.brush)
  const settings = useMemo(
    (): StrokeSettings => ({ tool: 'paint', ...brush }),
    [brush],
  )

  return (
    <StrokeOverlay
      documentId={documentId}
      step={step}
      settings={settings}
      label="Paint on the layer"
      description="Drag to paint. Escape drops the stroke being drawn."
    />
  )
}

/** The eraser on the canvas: erases with its own settings. */
export function EraserOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const eraser = useUiStore((state) => state.eraser)
  const settings = useMemo(
    (): StrokeSettings => ({ tool: 'eraser', ...eraser }),
    [eraser],
  )

  return (
    <StrokeOverlay
      documentId={documentId}
      step={step}
      settings={settings}
      label="Erase on the layer"
      description="Drag to erase. Escape drops the stroke being drawn."
    />
  )
}

/** The smudge on the canvas: drags the layer's colour with its own settings. */
export function SmudgeOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const smudge = useUiStore((state) => state.smudge)
  const settings = useMemo(
    (): StrokeSettings => ({ tool: 'smudge', ...smudge }),
    [smudge],
  )

  return (
    <StrokeOverlay
      documentId={documentId}
      step={step}
      settings={settings}
      label="Smudge on the layer"
      description="Drag to smudge. Escape drops the stroke being drawn."
    />
  )
}
