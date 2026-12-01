import { Suspense } from 'react'

import { layerToolById } from '@/features/layer-tools/layer-tool'
import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { OverlayContext } from '@/features/overlay/overlay-context'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { useViewport } from '@/features/viewport/use-viewport'
import { useUiStore } from '@/store/ui-store'

interface LayerToolOverlayProps {
  documentId: string
  tools: ReadonlyArray<LayerToolDefinition>
}

/**
 * What the picked layer tool draws on the picture, such as the brush. It is
 * placed inside the canvas like the overlay of a step's tool, and shows only
 * while the tool fits the selected step and the whole document is shown as
 * its edits make it, so what the tool does lands where it is seen.
 */
export function LayerToolOverlay({
  documentId,
  tools,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const preview = usePreview(documentId)
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const picked = useUiStore((state) => state.layerTool)
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const { viewport, frame } = useViewport(documentId)

  const tool = layerToolById(tools, picked)
  const size = preview?.size
  if (
    tool?.Overlay === undefined ||
    preview === undefined ||
    size === undefined ||
    frame === undefined
  )
    return null
  if (showOriginal || preview.view !== undefined || selectedId === undefined)
    return null
  const step = findStep(preview.pipeline, selectedId)?.step
  if (step === undefined || tool.unusableReason(step) !== undefined) return null
  const scale = (frame.pictureWidth * viewport.zoom) / size.width
  if (!Number.isFinite(scale) || scale <= 0) return null
  const { Overlay } = tool

  return (
    <OverlayContext value={{ size, scale }}>
      <div data-slot="layer-tool-overlay" className="absolute inset-0">
        <Suspense fallback={null}>
          <Overlay documentId={documentId} step={step} />
        </Suspense>
      </div>
    </OverlayContext>
  )
}
