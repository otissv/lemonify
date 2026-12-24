import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useState } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import { MaskGradientOverlay } from '@/features/masks/mask-part-overlays'
import { useOverlay } from '@/features/overlay/overlay-context'
import { canvasToLayer, layerToCanvas } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import { paintStroke } from '@/features/painting/painting-actions'
import type { GradientStroke } from '@/features/painting/stroke'
import { clipNow } from '@/features/painting/stroke-builder'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { useUiStore } from '@/store/ui-store'

type Place = [number, number]

const NO_LENGTH = 'Drag from where the gradient starts to where it ends.'

interface GradientPreviewProps {
  from: Place
  to: Place
  frame: LayerFrame
  canvas: Size
}

/** The line of the gradient being dragged, from its start to its end, on the canvas. */
function GradientPreview({
  from,
  to,
  frame,
  canvas,
}: GradientPreviewProps): React.JSX.Element {
  const { size } = useOverlay()
  const start = layerToCanvas({ x: from[0], y: from[1] }, frame)
  const end = layerToCanvas({ x: to[0], y: to[1] }, frame)
  return (
    <svg
      data-slot="gradient-preview"
      aria-hidden="true"
      className="absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      preserveAspectRatio="none"
      width={size.width}
      height={size.height}
    >
      <line
        x1={start.x}
        y1={start.y}
        x2={end.x}
        y2={end.y}
        className="stroke-foreground"
        strokeWidth={1}
        vectorEffect="non-scaling-stroke"
      />
      <circle
        cx={start.x}
        cy={start.y}
        r={3}
        className="fill-background stroke-foreground"
        vectorEffect="non-scaling-stroke"
      />
    </svg>
  )
}

/**
 * The gradient tool on the canvas (decision 34 of the painting to-do): a drag
 * gives where the gradient starts and ends, in the layer's own coordinates,
 * and on release it is saved as one gradient stroke on the selected pixel
 * layer, with the tool's settings, cut to the canvas. Escape drops it first.
 * On a mask it adds a gradient part to the mask's list instead (masks
 * decision 18).
 */
export function GradientOverlay({
  documentId,
  step,
  target,
}: LayerToolOverlayProps): React.JSX.Element | null {
  if (target.kind === 'mask')
    return <MaskGradientOverlay documentId={documentId} target={target} />
  return <LayerGradientOverlay documentId={documentId} step={step} />
}

function LayerGradientOverlay({
  documentId,
  step,
}: Omit<LayerToolOverlayProps, 'target'>): React.JSX.Element | null {
  const client = useQueryClient()
  const layer = isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  const settings = useUiStore((state) => state.gradient)
  const [from, setFrom] = useState<Place | undefined>(undefined)
  const [to, setTo] = useState<Place | undefined>(undefined)
  const [notice, setNotice] = useState('')

  const drop = useCallback((): void => {
    setFrom(undefined)
    setTo(undefined)
  }, [])

  useEffect(() => {
    if (from === undefined) return undefined
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      drop()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [drop, from])

  if (layer === undefined || placed === undefined) return null
  const { frame, canvas } = placed

  function layerPlaceOf(event: React.PointerEvent<HTMLElement>): Place {
    const rect = event.currentTarget.getBoundingClientRect()
    const at = canvasToLayer(
      {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      },
      frame,
    )
    return [at.x, at.y]
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = layerPlaceOf(event)
    setFrom(at)
    setTo(at)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (from === undefined) return
    event.stopPropagation()
    setTo(layerPlaceOf(event))
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (from === undefined || layer === undefined || placed === undefined)
      return
    event.stopPropagation()
    const end = layerPlaceOf(event)
    drop()
    if (end[0] === from[0] && end[1] === from[1]) {
      setNotice(NO_LENGTH)
      return
    }
    setNotice('')
    const stroke: GradientStroke = {
      id: crypto.randomUUID(),
      tool: 'gradient',
      type: settings.type,
      from,
      to: end,
      stops: settings.stops,
      opacity: settings.opacity,
      clip: clipNow(placed.canvas, placed.frame),
    }
    void paintStroke(client, documentId, layer.id, stroke)
  }

  return (
    <div
      role="application"
      aria-label="Draw a gradient on the layer"
      aria-description="Drag from where the gradient starts to where it ends. Escape drops it."
      data-slot="gradient-overlay"
      className="pointer-events-auto absolute inset-0 touch-none cursor-crosshair"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onPointerCancel={drop}
    >
      {from !== undefined && to !== undefined ? (
        <GradientPreview from={from} to={to} frame={frame} canvas={canvas} />
      ) : null}
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}
