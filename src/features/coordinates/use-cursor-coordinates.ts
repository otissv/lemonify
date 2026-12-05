import { useMemo } from 'react'

import {
  canvasToLayer,
  findLayerImage,
  layerFrame,
} from '@/features/painting/layer-space'
import type { Vector } from '@/features/painting/layer-space'
import { layerSettingsOf } from '@/features/pipeline/layer'
import { isImageLayer } from '@/features/pipeline/layer-kinds'
import { findStep } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { useCursorStore } from '@/store/cursor-store'
import { useUiStore } from '@/store/ui-store'

/** The pointer on the canvas, and on the layer asked for when it is an image layer whose image is known. */
export interface CursorCoordinates {
  canvas: Vector
  layer: Vector | undefined
}

/**
 * Where the pointer is on a document's canvas and, given an image layer, in
 * that layer's own coordinates (decision 2 of the agent painting to-do). The
 * conversion is the core's, the same `document step coordinates` is worked
 * out with, so whatever shows these numbers agrees with the CLI. Nothing
 * while the pointer is off the picture, or while the original is shown,
 * since that picture is not the canvas.
 */
export function useCursorCoordinates(
  documentId: string,
  stepId?: string,
): CursorCoordinates | undefined {
  const cursor = useCursorStore((state) =>
    state.cursor?.of === documentId ? state.cursor : undefined,
  )
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const preview = usePreview(documentId)

  return useMemo(() => {
    if (cursor === undefined || preview === undefined || showOriginal)
      return undefined
    const { canvas: size } = preview.pipeline
    const canvas = {
      x: cursor.share.x * size.width,
      y: cursor.share.y * size.height,
    }
    const step =
      stepId === undefined
        ? undefined
        : findStep(preview.pipeline, stepId)?.step
    if (step === undefined || !isImageLayer(step))
      return { canvas, layer: undefined }
    const found = findLayerImage(preview.document.sources, step.sourceId)
    if (!found.found) return { canvas, layer: undefined }
    const frame = layerFrame(size, found.image, layerSettingsOf(step))
    return { canvas, layer: canvasToLayer(canvas, frame) }
  }, [cursor, preview, showOriginal, stepId])
}
