import { ColourPickSurface } from '@/features/colour/colour-pick-surface'
import { DocumentStatusBar } from '@/features/coordinates/document-status-bar'
import { Canvas } from '@/features/documents/canvas'
import { OverlayLayer } from '@/features/overlay/overlay-layer'
import { LayerToolOverlay } from '@/features/layer-tools/layer-tool-overlay'
import { MaskViewLayer } from '@/features/masks/mask-view-layer'
import { ClickSelectLayer } from '@/features/masks/click-select-layer'
import { SelectionOutlineLayer } from '@/features/painting/selection-outline-layer'
import type { LayerToolEntry } from '@/features/layer-tools/layer-tool'
import { useDocument } from '@/features/documents/use-document'
import {
  AiGeneratingBadge,
  CanvasBadges,
  DrawTimingBadge,
  FrameRateBadge,
  MaskViewBadge,
  QuickMaskBadge,
  RenderingBadge,
} from '@/features/documents/canvas-status'
import { shownPictureSource } from '@/features/documents/use-shown-picture'
import type { PictureSize } from '@/features/documents/document-render'
import { usePreview } from '@/features/pipeline/use-preview'
import type { PipelinePreview } from '@/features/pipeline/use-preview'
import { useUiStore } from '@/store/ui-store'

/** The shown picture's size in its own pixels: the original's while comparing, else the render's, else the canvas's until the first render says. */
function pictureSize(
  preview: PipelinePreview,
  showOriginal: boolean,
): PictureSize {
  if (showOriginal && preview.source) {
    return { width: preview.source.width, height: preview.source.height }
  }
  return preview.size ?? preview.pipeline.canvas
}

interface DocumentViewProps {
  id: string
  /** The layer tools whose picked one may draw on the picture. */
  layerTools: ReadonlyArray<LayerToolEntry>
}

/** The image of a document: the result of its edits, or as uploaded while the person compares. */
export function DocumentView({
  id,
  layerTools,
}: DocumentViewProps): React.JSX.Element {
  const showOriginal = useUiStore((state) => state.showOriginal[id] ?? false)
  const debug = useUiStore((state) => state.debug)
  const { session, loadError } = useDocument(id)
  const preview = usePreview(id)

  if (loadError !== undefined) {
    return (
      <div className="flex size-full items-center justify-center">
        <p role="alert" className="text-body-md text-destructive">
          {loadError}
        </p>
      </div>
    )
  }

  if (!session || !preview) return <div className="size-full" />

  const { name } = preview.document

  const picture = shownPictureSource(preview, showOriginal)
  if (picture === undefined) {
    return (
      <div className="flex size-full items-center justify-center">
        <p role="status" className="text-body-md text-muted-foreground">
          Rendering…
        </p>
      </div>
    )
  }
  const size = pictureSize(preview, showOriginal)
  return (
    <div className="flex size-full flex-col">
      <div className="relative min-h-0 flex-1">
        <Canvas
          id={id}
          picture={picture}
          name={name}
          width={size.width}
          height={size.height}
          overlay={
            <>
              <OverlayLayer documentId={id} />
              <MaskViewLayer documentId={id} />
              <SelectionOutlineLayer documentId={id} />
              <LayerToolOverlay documentId={id} tools={layerTools} />
              <ClickSelectLayer documentId={id} />
              <ColourPickSurface picture={picture} />
            </>
          }
        />
        <CanvasBadges>
          <RenderingBadge documentId={id} />
          <QuickMaskBadge documentId={id} />
          <MaskViewBadge documentId={id} />
          <AiGeneratingBadge documentId={id} />
          {debug ? <FrameRateBadge picture={picture} /> : null}
          {debug ? <DrawTimingBadge /> : null}
        </CanvasBadges>
      </div>
      <DocumentStatusBar documentId={id} />
    </div>
  )
}
