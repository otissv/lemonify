import { Suspense } from 'react'

import {
  layerTargetOf,
  layerToolsFor,
  targetToolIds,
} from '@/features/layer-tools/layer-target'
import { layerToolById } from '@/features/layer-tools/layer-tool'
import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import { OverlayContext } from '@/features/overlay/overlay-context'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { useViewport } from '@/features/viewport/use-viewport'
import { useUiStore } from '@/store/ui-store'

interface LayerToolOverlayProps {
  documentId: string
  tools: ReadonlyArray<LayerToolEntry>
}

/**
 * What the picked layer tool draws on the picture, such as the brush. It is
 * placed inside the canvas like the overlay of a step's tool, and shows only
 * while the tool fits the selected step and the whole document is shown as
 * its edits make it, so what the tool does lands where it is seen. A tool
 * shows only on what it works on: a layer of a kind that lists it, or a mask.
 */
export function LayerToolOverlay({
  documentId,
  tools,
}: LayerToolOverlayProps): React.JSX.Element | null {
  const preview = usePreview(documentId)
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const picked = useUiStore((state) => state.layerTool)
  const maskPicked = useUiStore(
    (state) => state.maskPicked[documentId] ?? false,
  )
  const quickMask = useUiStore((state) => state.quickMask[documentId] ?? false)
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const { viewport, frame } = useViewport(documentId)

  const size = preview?.size
  if (preview === undefined || size === undefined || frame === undefined)
    return null
  if (showOriginal || preview.view !== undefined || selectedId === undefined)
    return null
  const step = findStep(preview.pipeline, selectedId)?.step
  const target = layerTargetOf(step, maskPicked, quickMask)
  if (step === undefined || target === undefined) return null
  const tool = layerToolById(
    layerToolsFor(tools, targetToolIds(target)),
    picked,
  )
  if (tool?.Overlay === undefined) return null
  if (tool.unusableReason?.(target) !== undefined) return null
  const scale = (frame.pictureWidth * viewport.zoom) / size.width
  if (!Number.isFinite(scale) || scale <= 0) return null
  const { Overlay } = tool

  return (
    <OverlayContext value={{ size, scale }}>
      <div data-slot="layer-tool-overlay" className="absolute inset-0">
        <Suspense fallback={null}>
          <Overlay documentId={documentId} step={step} target={target} />
        </Suspense>
      </div>
    </OverlayContext>
  )
}
