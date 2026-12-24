import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useEffect, useMemo, useRef } from 'react'

import { canvasClip } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import type { Selection } from '@/features/painting/selection'
import {
  clearPlaced,
  drawPlaced,
  pixelsPicture,
  PLACED_SIDE,
  placedBacking,
} from '@/features/painting/placed-picture'
import type { PicturePlace } from '@/features/painting/placed-picture'
import { selectionOutline } from '@/features/painting/selection-outline'
import { useLayerFrame } from '@/features/painting/use-layer-frame'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import {
  bitmapOfPng,
  selectionOutlineQuery,
} from '@/features/masks/mask-picture-queries'
import { StrokeClipSchema } from '@/features/painting/stroke'
import { stepsReadOnlyThemselves } from '@/features/render-engine/pictures/masked-picture'
import { useStableValue } from '@/lib/use-stable-value'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'
import { useUiStore } from '@/store/ui-store'

/** The most pixels across the outline is worked out at, and drawn at. */
const OUTLINE_SIDE = PLACED_SIDE

/** Draws the outline, worked out in the layer's coordinates, where the layer sits on the canvas. */
function drawOutline(
  element: HTMLCanvasElement,
  picture: CanvasImageSource,
  outline: PicturePlace,
  frame: LayerFrame,
  canvas: Size,
): void {
  clearPlaced(element)
  drawPlaced(element, picture, outline, frame, canvas)
}

interface OutlineCanvasProps {
  documentId: string
  selection: Selection
  frame: LayerFrame
  canvas: Size
}

/** The outline worked out in the browser, for a selection that reads nothing but itself. */
function useLocalOutline(
  element: React.RefObject<HTMLCanvasElement | null>,
  { selection, frame, canvas }: OutlineCanvasProps,
  local: boolean,
): void {
  const outline = useMemo(
    () =>
      local
        ? selectionOutline(selection, canvasClip(canvas, frame), OUTLINE_SIDE)
        : undefined,
    [selection, canvas, frame, local],
  )
  useEffect(() => {
    if (element.current === null || outline === undefined) return
    const picture = pixelsPicture(outline.data, outline.width, outline.height)
    if (picture !== undefined)
      drawOutline(element.current, picture, outline, frame, canvas)
  }, [element, outline, frame, canvas])
}

/** The outline drawn by the server, for a selection whose loaded mask reads library images or painting (masks decision 16); kept until a newer one arrives. */
function useServerOutline(
  element: React.RefObject<HTMLCanvasElement | null>,
  { documentId, selection, frame, canvas }: OutlineCanvasProps,
  local: boolean,
): void {
  /** The server reads the painting of the mask as it is saved. */
  const saved = usePipelineStore(
    (state) => documentSession(state, documentId)?.pending.length === 0,
  )
  const { data: drawn, isError } = useQuery({
    ...selectionOutlineQuery({
      selection,
      clip: StrokeClipSchema.parse(canvasClip(canvas, frame)),
      longestSide: OUTLINE_SIDE,
    }),
    enabled: !local && saved,
    placeholderData: keepPreviousData,
  })

  useEffect(() => {
    if (local || !isError || element.current === null) return
    clearPlaced(element.current)
  }, [element, isError, local])

  useEffect(() => {
    if (local || drawn === undefined) return
    let current = true
    void bitmapOfPng(drawn.png).then(
      (picture) => {
        if (current && element.current !== null)
          drawOutline(element.current, picture, drawn, frame, canvas)
        picture.close()
      },
      () => {
        if (current && element.current !== null) clearPlaced(element.current)
      },
    )
    return () => {
      current = false
    }
  }, [element, drawn, frame, canvas, local])
}

function OutlineCanvas(props: OutlineCanvasProps): React.JSX.Element {
  const element = useRef<HTMLCanvasElement>(null)
  const backing = placedBacking(props.canvas)
  const local = stepsReadOnlyThemselves(props.selection.steps)
  useLocalOutline(element, props, local)
  useServerOutline(element, props, local)
  return (
    <div
      aria-hidden="true"
      data-slot="selection-outline"
      className="pointer-events-none absolute inset-0"
    >
      <canvas
        ref={element}
        width={backing.width}
        height={backing.height}
        className="pointer-events-none absolute inset-0 size-full [image-rendering:pixelated]"
      />
    </div>
  )
}

/**
 * The edge of what is selected on the selected pixel layer, over the picture
 * (decision 38 of the painting to-do), whichever tool is picked, so what
 * painting will be kept to is always seen. It is worked out with the coverage
 * painting is masked with, and shows while the document is shown as its edits
 * make it.
 */
export function SelectionOutlineLayer({
  documentId,
}: {
  documentId: string
}): React.JSX.Element | null {
  const preview = usePreview(documentId)
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const step =
    preview === undefined || selectedId === undefined
      ? undefined
      : findStep(preview.pipeline, selectedId)?.step
  const layer = step !== undefined && isPixelLayer(step) ? step : undefined
  const placed = useStableValue(useLayerFrame(documentId, layer))
  if (
    layer?.selection === undefined ||
    placed === undefined ||
    showOriginal ||
    preview?.view !== undefined
  )
    return null
  return (
    <OutlineCanvas
      documentId={documentId}
      selection={layer.selection}
      frame={placed.frame}
      canvas={placed.canvas}
    />
  )
}
