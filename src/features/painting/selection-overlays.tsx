import { useEffect, useRef, useState } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import { canvasToLayer } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import {
  editSelection,
  setSelection,
} from '@/features/painting/painting-actions'
import { wandArea } from '@/features/painting/select-functions'
import type {
  SelectionShape,
  SelectionShapeMode,
} from '@/features/painting/selection'
import {
  dragShape,
  lassoShape,
  modeOf,
} from '@/features/painting/selection-shapes'
import type { DragShapeKind } from '@/features/painting/selection-shapes'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { useUiStore } from '@/store/ui-store'

interface Vector {
  x: number
  y: number
}

/** How near the first corner, in canvas pixels on screen, a click closes a polygon. */
const CLOSE_DISTANCE = 6
const NOT_SELECTED = 'The area could not be selected.'
const SURFACE =
  'pointer-events-auto absolute inset-0 touch-none cursor-crosshair'

interface Target {
  stepId: string
  frame: LayerFrame
  canvas: Size
}

function useSelectTarget(
  documentId: string,
  step: LayerToolOverlayProps['step'],
): Target | undefined {
  const layer = isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  if (layer === undefined || placed === undefined) return undefined
  return { stepId: layer.id, frame: placed.frame, canvas: placed.canvas }
}

/** Where the pointer is on the canvas, in its pixels. */
function canvasPoint(
  event: React.PointerEvent<HTMLElement>,
  canvas: Size,
): Vector {
  const rect = event.currentTarget.getBoundingClientRect()
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height,
  }
}

/** Selects a shape as one change, joined by `mode` at the strength the options set; no shape with a new selection selects nothing, as a click does in Photoshop. Answers why it could not be made, or ''. */
function selectShape(
  documentId: string,
  stepId: string,
  shape: SelectionShape | undefined,
  mode: SelectionShapeMode,
): string {
  if (shape !== undefined) {
    const { strength } = useUiStore.getState().select
    return editSelection(documentId, stepId, {
      shape: { mode, shape, strength },
    })
  }
  if (mode === 'new') setSelection(documentId, stepId, null)
  return ''
}

function isStart(event: React.PointerEvent<HTMLElement>): boolean {
  return event.button === 0 && event.isPrimary
}

/** The outline of the shape being made, in canvas pixels, dashed black on white so it shows on any picture. */
function ShapeFeedback({
  canvas,
  points,
  closed,
}: {
  canvas: Size
  points: ReadonlyArray<Vector>
  closed: boolean
}): React.JSX.Element | null {
  if (points.length < 2) return null
  const path = `M${points.map(({ x, y }) => `${x} ${y}`).join(' L')}${closed ? ' Z' : ''}`
  return (
    <svg
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      preserveAspectRatio="none"
    >
      <path
        d={path}
        fill="none"
        stroke="white"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <path
        d={path}
        fill="none"
        stroke="black"
        strokeWidth={1}
        strokeDasharray="4 4"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

function rectangleOutline(from: Vector, to: Vector): Vector[] {
  return [from, { x: to.x, y: from.y }, to, { x: from.x, y: to.y }]
}

const DRAG_LABELS: Readonly<Record<DragShapeKind, string>> = {
  rectangle: 'Select a rectangle of the layer',
  ellipse: 'Select an ellipse of the layer',
}

/** A marquee on the canvas: a drag selects the rectangle or ellipse it spans. */
function DragSelectOverlay({
  documentId,
  step,
  kind,
}: LayerToolOverlayProps & { kind: DragShapeKind }): React.JSX.Element | null {
  const target = useSelectTarget(documentId, step)
  const picked = useUiStore((state) => state.select.mode)
  const [drag, setDrag] = useState<{ from: Vector; to: Vector }>()
  const [notice, setNotice] = useState('')
  if (target === undefined) return null
  const { canvas, frame, stepId } = target

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (!isStart(event)) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    const at = canvasPoint(event, canvas)
    setDrag({ from: at, to: at })
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (drag === undefined) return
    setDrag({ from: drag.from, to: canvasPoint(event, canvas) })
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (drag === undefined) return
    setDrag(undefined)
    const shape = dragShape(kind, drag.from, canvasPoint(event, canvas), frame)
    setNotice(selectShape(documentId, stepId, shape, modeOf(event, picked)))
  }

  return (
    <div
      role="application"
      aria-label={DRAG_LABELS[kind]}
      aria-description="Drag to select. Hold Shift to add, Alt to subtract, or both to intersect."
      data-slot="select-overlay"
      className={SURFACE}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setDrag(undefined)}
    >
      {drag === undefined ? null : (
        <ShapeFeedback
          canvas={canvas}
          points={rectangleOutline(drag.from, drag.to)}
          closed
        />
      )}
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}

export function RectangleSelectOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element {
  return <DragSelectOverlay {...props} kind="rectangle" />
}

export function EllipseSelectOverlay(
  props: LayerToolOverlayProps,
): React.JSX.Element {
  return <DragSelectOverlay {...props} kind="ellipse" />
}

/** The lasso on the canvas: the path dragged, closed, is selected. */
export function LassoOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const target = useSelectTarget(documentId, step)
  const picked = useUiStore((state) => state.select.mode)
  const [path, setPath] = useState<Vector[]>()
  const [notice, setNotice] = useState('')
  if (target === undefined) return null
  const { canvas, frame, stepId } = target

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (!isStart(event)) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture?.(event.pointerId)
    setPath([canvasPoint(event, canvas)])
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (path === undefined) return
    setPath([...path, canvasPoint(event, canvas)])
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (path === undefined) return
    setPath(undefined)
    const shape = lassoShape([...path, canvasPoint(event, canvas)], frame)
    setNotice(selectShape(documentId, stepId, shape, modeOf(event, picked)))
  }

  return (
    <div
      role="application"
      aria-label="Select around a part of the layer"
      aria-description="Drag around the part to select. Hold Shift to add, Alt to subtract, or both to intersect."
      data-slot="select-overlay"
      className={SURFACE}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={() => setPath(undefined)}
    >
      {path === undefined ? null : (
        <ShapeFeedback canvas={canvas} points={path} closed={false} />
      )}
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}

/** The polygonal lasso on the canvas: corners clicked one by one, closed by a double-click, a click on the first corner, or Enter. */
export function PolygonLassoOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const target = useSelectTarget(documentId, step)
  const picked = useUiStore((state) => state.select.mode)
  const [corners, setCorners] = useState<Vector[]>([])
  const [hover, setHover] = useState<Vector>()
  const [notice, setNotice] = useState('')
  const latest = useRef({ corners, target, picked })
  latest.current = { corners, target, picked }

  useEffect(() => {
    function close(keys: { shiftKey: boolean; altKey: boolean }): void {
      const now = latest.current
      if (now.target === undefined || now.corners.length === 0) return
      const shape = lassoShape(now.corners, now.target.frame)
      setCorners([])
      setNotice(
        selectShape(
          documentId,
          now.target.stepId,
          shape,
          modeOf(keys, now.picked),
        ),
      )
    }
    function handleKeyDown(event: KeyboardEvent): void {
      if (latest.current.corners.length === 0) return
      if (event.key === 'Enter') close(event)
      else if (event.key === 'Escape') setCorners([])
      else if (event.key === 'Backspace')
        setCorners((current) => current.slice(0, -1))
      else return
      event.preventDefault()
      event.stopPropagation()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [documentId])

  if (target === undefined) return null
  const { canvas, frame, stepId } = target

  function closeWith(
    points: ReadonlyArray<Vector>,
    keys: { shiftKey: boolean; altKey: boolean },
  ): void {
    setCorners([])
    setNotice(
      selectShape(
        documentId,
        stepId,
        lassoShape(points, frame),
        modeOf(keys, picked),
      ),
    )
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (!isStart(event)) return
    event.stopPropagation()
    event.preventDefault()
    const at = canvasPoint(event, canvas)
    const first = corners[0]
    const rect = event.currentTarget.getBoundingClientRect()
    const onScreen = rect.width / canvas.width
    const nearFirst =
      first !== undefined &&
      Math.hypot(at.x - first.x, at.y - first.y) * onScreen <= CLOSE_DISTANCE
    if (nearFirst && corners.length >= 3) closeWith(corners, event)
    else setCorners([...corners, at])
  }

  function handleDoubleClick(event: React.MouseEvent<HTMLElement>): void {
    event.preventDefault()
    closeWith(corners, event)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (corners.length > 0) setHover(canvasPoint(event, canvas))
  }

  const shown = hover === undefined ? corners : [...corners, hover]
  return (
    <div
      role="application"
      aria-label="Select a polygon of the layer"
      aria-description="Click each corner; double-click or press Enter to close. Backspace takes the last corner back, Escape drops them all."
      data-slot="select-overlay"
      className={SURFACE}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onDoubleClick={handleDoubleClick}
    >
      <ShapeFeedback canvas={canvas} points={shown} closed={false} />
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}

/** Why the core refused the magic wand, as its message says, or a plain reason when it gave none. */
function refusalOf(error: unknown): string {
  return error instanceof Error && error.message !== ''
    ? error.message
    : NOT_SELECTED
}

/** The magic wand on the canvas: a click asks the core for the area of similar colour around the point, from the layer's own pixels, and selects it. A click while it is finding one does nothing. */
export function WandOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const target = useSelectTarget(documentId, step)
  const settings = useUiStore((state) => state.select)
  const [notice, setNotice] = useState('')
  const finding = useRef(false)
  if (target === undefined) return null
  const { canvas, frame, stepId } = target

  async function selectAt(
    at: [number, number],
    mode: SelectionShapeMode,
  ): Promise<void> {
    finding.current = true
    try {
      const area = await wandArea({
        data: {
          documentId,
          stepId,
          request: {
            at,
            tolerance: settings.tolerance,
            contiguous: settings.contiguous,
          },
        },
      })
      setNotice(selectShape(documentId, stepId, { kind: 'area', area }, mode))
    } catch (error) {
      setNotice(refusalOf(error))
    } finally {
      finding.current = false
    }
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (!isStart(event)) return
    event.stopPropagation()
    event.preventDefault()
    if (finding.current) return
    const at = canvasToLayer(canvasPoint(event, canvas), frame)
    void selectAt([at.x, at.y], modeOf(event, settings.mode))
  }

  return (
    <div
      role="application"
      aria-label="Select an area of similar colour"
      aria-description="Click to select the area of similar colour around the point. Hold Shift to add, Alt to subtract, or both to intersect."
      data-slot="select-overlay"
      className={SURFACE}
      onPointerDown={handlePointerDown}
    >
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}
