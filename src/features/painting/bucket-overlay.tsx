import { useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import type { LayerToolOverlayProps } from '@/features/layer-tools/layer-tool'
import { canvasToLayer } from '@/features/painting/layer-space'
import { bucketStroke } from '@/features/painting/paint-bucket-client'
import { paintStroke } from '@/features/painting/painting-actions'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { useUiStore } from '@/store/ui-store'

const NOT_FILLED = 'The area could not be filled.'

/** Why the core refused a fill, as its message says, or a plain reason when it gave none. */
function refusalOf(error: unknown): string {
  return error instanceof Error && error.message !== ''
    ? error.message
    : NOT_FILLED
}

/**
 * The paint bucket on the canvas (decisions 35 and 40 of the painting to-do):
 * a click asks the core for the area of similar colour around the point, found
 * from the selected pixel layer's own pixels as they are saved, and saves the
 * stroke it gives as one change. The fill shows once the core answers; a
 * click while it is finding an area does nothing.
 */
export function BucketOverlay({
  documentId,
  step,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const client = useQueryClient()
  const layer = isPixelLayer(step) ? step : undefined
  const placed = useLayerFrame(documentId, layer)
  const settings = useUiStore((state) => state.bucket)
  const [notice, setNotice] = useState('')
  const finding = useRef(false)

  if (layer === undefined || placed === undefined) return null
  const { frame, canvas } = placed
  const stepId = layer.id

  async function fillAt(at: [number, number]): Promise<void> {
    finding.current = true
    try {
      const stroke = await bucketStroke({
        documentId,
        stepId,
        request: { id: crypto.randomUUID(), ...settings, at },
      })
      setNotice('')
      await paintStroke(client, documentId, stepId, stroke)
    } catch (error) {
      setNotice(refusalOf(error))
    } finally {
      finding.current = false
    }
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    if (finding.current) return
    const rect = event.currentTarget.getBoundingClientRect()
    const at = canvasToLayer(
      {
        x: ((event.clientX - rect.left) / rect.width) * canvas.width,
        y: ((event.clientY - rect.top) / rect.height) * canvas.height,
      },
      frame,
    )
    void fillAt([at.x, at.y])
  }

  return (
    <div
      role="application"
      aria-label="Fill an area of the layer"
      aria-description="Click to fill the area of similar colour around the point."
      data-slot="bucket-overlay"
      className="pointer-events-auto absolute inset-0 touch-none cursor-crosshair"
      onPointerDown={handlePointerDown}
    >
      <p role="status" className="sr-only">
        {notice}
      </p>
    </div>
  )
}
