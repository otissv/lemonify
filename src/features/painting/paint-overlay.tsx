import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import { maskTargetName } from '@/features/layer-tools/layer-target'
import { MaskStrokeOverlay } from '@/features/masks/mask-stroke-overlay'
import { useOverlay } from '@/features/overlay/overlay-context'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import {
  BrushCursor,
  hideCursor,
  showCursorAt,
} from '@/features/painting/brush-cursor'
import type { StrokeSettings } from '@/features/painting/brush-settings'
import { canvasToLayer, layerToCanvas } from '@/features/painting/layer-space'
import type { Vector } from '@/features/painting/layer-space'
import { paintStroke } from '@/features/painting/painting-actions'
import { growRoughLine, LiveStrokes } from '@/features/painting/rough-strokes'
import {
  pointerPressure,
  StrokeDraft,
  strokePoint,
} from '@/features/painting/stroke-builder'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { usePreview } from '@/features/pipeline/use-preview'
import {
  hideCrosshair,
  showCrosshairAt,
  SourceCrosshair,
} from '@/features/painting/source-crosshair'
import { pictureSourceId } from '@/features/documents/picture-source'
import { useEngineStrokes } from '@/features/painting/use-engine-strokes'
import { LiveStrokeOn } from '@/features/pipeline/plan/live-stroke'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'
import { useUiStore } from '@/store/ui-store'

/**
 * A stroke being drawn, or drawn and waiting for the picture that has it:
 * where it went on the canvas, the tool's settings it went with, and the
 * stroke as it will be saved. It grows in place at each pen move, which
 * React is not told of (decision 41 of the browser preview to-do): React
 * knows only which strokes there are.
 */
interface DrawnStroke {
  /** The id the stroke is saved with. */
  id: string
  canvasPoints: Vector[]
  /** The stroke as the pointer has given it, which makes the stroke to send and the one the engine draws. */
  draft: StrokeDraft
  settings: StrokeSettings
  /** The stroke on its layer as it will be saved, for the engine to draw. */
  live: LiveStroke
}

/** A stroke as the pointer has drawn it so far. */
type Rough = Omit<DrawnStroke, 'live'>

/**
 * What a tool that copies from a source adds to the overlay (decision 29 of
 * the painting to-do): a press that sets the source instead of drawing, the
 * settings each stroke starts with, and where its crosshair shows. Points
 * are in the layer's own coordinates.
 */
export interface StrokeSource {
  /** Whether this press sets the source rather than drawing. */
  picks(event: { altKey: boolean }): boolean
  pick(at: Vector): void
  /** The settings of a stroke starting at `start`; undefined when it cannot start yet. */
  startAt(start: Vector): StrokeSettings | undefined
  /** Where the crosshair shows for the pointer at `at`, with the stroke being drawn if there is one; undefined when it is hidden. */
  crosshairAt(
    at: Vector,
    drawing: StrokeSettings | undefined,
  ): Vector | undefined
  /** What is said when a stroke cannot start yet. */
  notReady: string
}

interface StrokeOverlayProps extends Omit<LayerToolOverlayProps, 'target'> {
  /** The tool's settings, with the kind of stroke it makes. */
  settings: StrokeSettings
  /** For a tool that copies from a source: how it picks it and where it shows. */
  source?: StrokeSource
  /** What the drawing surface is called, for assistive technology. */
  label: string
  /** How to use the surface. */
  description: string
}

/**
 * A stroke tool on the canvas (decisions 18 and 26 of the painting to-do): a
 * stroke runs from the pen going down to it lifting and is saved then, as
 * one change on the selected pixel layer's painting; Escape drops it first.
 * A pen move changes no React state (decision 41 of the browser preview
 * to-do): the stroke grows in place, goes straight to the browser picture
 * store for the engine to draw, and the brush's ring and the rough line are
 * moved on the page directly.
 * The picture is taken
 * to be the canvas the layer is drawn on, so a point is placed by its share
 * of the picture. It knows nothing of the tool beyond the settings it is given.
 */
export function StrokeOverlay({
  documentId,
  step,
  settings,
  source,
  label,
  description,
}: StrokeOverlayProps): React.JSX.Element | null {
  const client = useQueryClient()
  const layer = isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  const { size } = useOverlay()
  const preview = usePreview(documentId)
  const [live, setLive] = useState<ReadonlyArray<DrawnStroke>>([])
  const drawing = useRef<DrawnStroke | undefined>(undefined)
  const roughLines = useRef<SVGSVGElement>(null)
  const cursor = useRef<SVGGElement>(null)
  const crosshair = useRef<SVGGElement>(null)
  const [notice, setNotice] = useState('')
  const engine = useEngineStrokes(documentId, live, setLive)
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
  const { selection } = layer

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

  function liveOf(stroke: Rough): LiveStroke {
    return {
      stepId,
      on: LiveStrokeOn.Layer,
      stroke: stroke.draft.saved(canvas, frame),
      revision: stroke.draft.length,
    }
  }

  function addPoint(
    stroke: Rough,
    at: Vector,
    event: React.PointerEvent<HTMLElement>,
  ): boolean {
    const added = stroke.draft.add(
      strokePoint(at, pointerPressure(event, stroke.settings), frame),
    )
    if (added) stroke.canvasPoints.push(at)
    return added
  }

  function placeCrosshair(at: Vector): void {
    const shown = source?.crosshairAt(
      canvasToLayer(at, frame),
      drawing.current?.settings,
    )
    if (shown === undefined) hideCrosshair(crosshair.current)
    else showCrosshairAt(crosshair.current, layerToCanvas(shown, frame))
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    const at = canvasPointOf(shareOf(event))
    const start = canvasToLayer(at, frame)
    if (source?.picks(event)) {
      source.pick(start)
      setNotice('')
      return
    }
    const strokeSettings =
      source === undefined ? settings : source.startAt(start)
    if (strokeSettings === undefined) {
      setNotice(source?.notReady ?? '')
      return
    }
    setNotice('')
    event.currentTarget.setPointerCapture(event.pointerId)
    const id = crypto.randomUUID()
    const rough: Rough = {
      id,
      canvasPoints: [],
      draft: new StrokeDraft(id, strokeSettings, selection),
      settings: strokeSettings,
    }
    addPoint(rough, at, event)
    const stroke: DrawnStroke = { ...rough, live: liveOf(rough) }
    drawing.current = stroke
    setLive((current) => [...current, stroke])
    placeCrosshair(at)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    const at = canvasPointOf(shareOf(event))
    showCursorAt(cursor.current, at)
    placeCrosshair(at)
    const stroke = drawing.current
    if (stroke === undefined) return
    event.stopPropagation()
    if (!addPoint(stroke, at, event)) return
    stroke.live = liveOf(stroke)
    growRoughLine(roughLines.current, stroke.id, at)
    engine.changed()
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    const stroke = drawing.current
    if (stroke === undefined) return
    event.stopPropagation()
    drawing.current = undefined
    placeCrosshair(canvasPointOf(shareOf(event)))
    void paintStroke(
      client,
      documentId,
      stepId,
      stroke.draft.finished(canvas, frame),
    ).then((saved) => {
      if (!saved)
        setLive((current) => current.filter(({ id }) => id !== stroke.id))
    })
  }

  function handlePointerLeave(): void {
    hideCursor(cursor.current)
    if (drawing.current === undefined) hideCrosshair(crosshair.current)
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
        ref={roughLines}
        aria-hidden="true"
        className="absolute inset-0 size-full overflow-visible"
        viewBox={`0 0 ${canvas.width} ${canvas.height}`}
        preserveAspectRatio="none"
        width={size.width}
        height={size.height}
      >
        {engine.draws ? null : <LiveStrokes strokes={live} scale={scale} />}
        <BrushCursor ref={cursor} radius={(settings.size / 2) * scale} />
        {source === undefined ? null : <SourceCrosshair ref={crosshair} />}
      </svg>
      {source === undefined ? null : (
        <p role="status" className="sr-only">
          {notice}
        </p>
      )}
    </div>
  )
}

/** The brush on the canvas: paints in its colour on a layer, and in the mask's foreground grey on a mask (masks decision 10). */
export function BrushOverlay({
  documentId,
  step,
  target,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const brush = useUiStore((state) => state.brush)
  const foreground = useUiStore((state) => state.maskColours.foreground)
  const settings = useMemo(
    (): StrokeSettings => ({ tool: 'paint', ...brush }),
    [brush],
  )
  const maskSettings = useMemo(
    () => ({ tool: 'paint' as const, ...brush, colour: foreground }),
    [brush, foreground],
  )

  if (target.kind === 'mask')
    return (
      <MaskStrokeOverlay
        documentId={documentId}
        target={target}
        settings={maskSettings}
        label={`Paint on ${maskTargetName(target)}`}
        description={`Drag to paint ${maskTargetName(target)}: black hides, white shows. At the keyboard, move with the arrow keys and hold Space to paint. Escape drops the stroke being drawn.`}
      />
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

/** The eraser on the canvas: erases a layer with its own settings, and paints a mask's background grey (masks decision 10). */
export function EraserOverlay({
  documentId,
  step,
  target,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const eraser = useUiStore((state) => state.eraser)
  const background = useUiStore((state) => state.maskColours.background)
  const settings = useMemo(
    (): StrokeSettings => ({ tool: 'eraser', ...eraser }),
    [eraser],
  )
  const maskSettings = useMemo(
    () => ({ tool: 'paint' as const, ...eraser, colour: background }),
    [eraser, background],
  )

  if (target.kind === 'mask')
    return (
      <MaskStrokeOverlay
        documentId={documentId}
        target={target}
        settings={maskSettings}
        label={`Erase on ${maskTargetName(target)}`}
        description={`Drag to paint ${maskTargetName(target)} in the background grey. At the keyboard, move with the arrow keys and hold Space to paint. Escape drops the stroke being drawn.`}
      />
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
