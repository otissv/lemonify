import { useEffect, useMemo, useRef, useState } from 'react'

import type { MaskTarget } from '@/features/layer-tools/layer-target'
import { useLayerTarget } from '@/features/layer-tools/use-layer-target'
import { maskOf } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { maskViewImage } from '@/features/masks/mask-functions'
import type { MaskPixels } from '@/features/masks/mask-image'
import {
  maskAlonePixels,
  maskTintPixels,
  maskViewPicture,
  maskViewSelection,
  plannedMaskViewPicture,
} from '@/features/masks/mask-view'
import {
  usePlannedMask,
  usePlannedMaskImages,
} from '@/features/masks/use-planned-mask'
import type { MaskViewPicture } from '@/features/masks/mask-view'
import { useMaskSpace } from '@/features/masks/use-mask-space'
import { canvasClip } from '@/features/painting/layer-space'
import type { LayerFrame } from '@/features/painting/layer-space'
import {
  clearPlaced,
  drawPlaced,
  pixelsPicture,
  PLACED_SIDE,
  placedBacking,
} from '@/features/painting/placed-picture'
import type { Selection } from '@/features/painting/selection'
import { StrokeClipSchema } from '@/features/painting/stroke'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import type { Size } from '@/features/pipeline/layer-geometry'
import { PipelineStepKind } from '@/features/pipeline/pipeline'
import { usePreview } from '@/features/pipeline/use-preview'
import { stepsReadOnlyThemselves } from '@/features/render-engine/pictures/masked-picture'
import { useStableValue } from '@/lib/use-stable-value'
import { useUiStore } from '@/store/ui-store'

/** What shows outside the mask's space while the mask is shown alone: nothing there shows. */
const HIDDEN = '#000000'

/** What the canvas shows of a mask target, as a selection in the mask's own space: the selection itself in Quick Mask, else the mask loaded whole; undefined for a Quick Mask with nothing selected. */
function viewedSelection(
  target: MaskTarget,
  canvas: Size,
): Selection | undefined {
  const { step } = target
  if (target.of === 'selection')
    return isPixelLayer(step) ? step.selection : undefined
  const mask: Mask | undefined =
    step.kind === PipelineStepKind.MaskLayer
      ? step.mask
      : step.mask === undefined
        ? undefined
        : maskOf(step.mask)
  return mask === undefined ? undefined : maskViewSelection(mask, canvas)
}

/** Whether the browser can work out a mask its plan does not draw from the mask alone: it reads no painting and no library image. */
function readsOnlyItself(selection: Selection | undefined): boolean {
  if (selection === undefined) return true
  for (const step of selection.steps) {
    if (step.op !== 'shape' || step.shape.kind !== 'mask') continue
    const loaded = step.shape.mask
    if (loaded.mask.painting !== undefined) return false
    if (!stepsReadOnlyThemselves(loaded.mask.steps)) return false
  }
  return stepsReadOnlyThemselves(selection.steps)
}

/** Greys read back from the one-channel PNG the server draws. */
async function greysOfPng(
  png: string,
): Promise<Uint8Array<ArrayBuffer> | undefined> {
  const bytes = Uint8Array.from(atob(png), (char) => char.charCodeAt(0))
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: 'image/png' }),
  )
  const reader = document.createElement('canvas')
  reader.width = bitmap.width
  reader.height = bitmap.height
  const context = reader.getContext('2d')
  if (context === null) {
    bitmap.close()
    return undefined
  }
  context.drawImage(bitmap, 0, 0)
  bitmap.close()
  const { data } = context.getImageData(0, 0, reader.width, reader.height)
  const greys = new Uint8Array(reader.width * reader.height)
  for (let index = 0; index < greys.length; index += 1)
    greys[index] = data[index * 4] ?? 0
  return greys
}

interface MaskViewCanvasProps {
  documentId: string
  target: MaskTarget
  alone: boolean
  frame: LayerFrame
  canvas: Size
}

function readFrom(
  images: ReadonlyMap<string, MaskPixels>,
): (path: string) => MaskPixels {
  return (path) => {
    const pixels = images.get(path)
    if (pixels === undefined)
      throw new Error(`The mask's image at ${path} was not read.`)
    return pixels
  }
}

/** The mask's greys: worked out here for a mask the browser plan draws, with the strokes being painted on it, or one that reads only itself; else drawn by the server and kept until newer ones arrive. */
function useMaskGreys({
  documentId,
  target,
  frame,
  canvas,
}: MaskViewCanvasProps): MaskViewPicture | undefined {
  const selection = useMemo(
    () => viewedSelection(target, canvas),
    [target, canvas],
  )
  const clip = useMemo(() => canvasClip(canvas, frame), [canvas, frame])
  const planned = usePlannedMask(documentId, target)
  const plannedImages = usePlannedMaskImages(planned)
  const plannedPicture = useMemo(
    () =>
      planned === undefined || plannedImages === undefined
        ? undefined
        : plannedMaskViewPicture(
            planned,
            canvas,
            clip,
            PLACED_SIDE,
            readFrom(plannedImages),
          ),
    [planned, plannedImages, canvas, clip],
  )
  const local = planned !== undefined || readsOnlyItself(selection)
  const localPicture = useMemo(
    () =>
      local && planned === undefined
        ? maskViewPicture(selection, clip, PLACED_SIDE)
        : undefined,
    [local, planned, selection, clip],
  )
  const [served, setServed] = useState<MaskViewPicture | undefined>(undefined)
  /** What the server draws from, kept while it is the same, so a render that changes nothing asks it nothing. */
  const asked = useStableValue({ step: target.step, of: target.of, clip })
  useEffect(() => {
    if (local) return
    let current = true
    void maskViewImage({
      data: {
        documentId,
        stepId: asked.step.id,
        of: asked.of,
        clip: StrokeClipSchema.parse(asked.clip),
        longestSide: PLACED_SIDE,
      },
    })
      .then(async (drawn) => {
        const greys = await greysOfPng(drawn.png)
        if (current && greys !== undefined) setServed({ ...drawn, greys })
      })
      .catch(() => {
        if (current) setServed(undefined)
      })
    return () => {
      current = false
    }
  }, [documentId, asked, local])
  if (planned !== undefined) return plannedPicture
  return local ? localPicture : served
}

function MaskViewCanvas(props: MaskViewCanvasProps): React.JSX.Element {
  const element = useRef<HTMLCanvasElement>(null)
  const picture = useMaskGreys(props)
  const { alone, frame, canvas } = props
  useEffect(() => {
    const drawn = element.current
    if (drawn === null) return
    clearPlaced(drawn, alone ? HIDDEN : undefined)
    if (picture === undefined) return
    const pixels = alone
      ? maskAlonePixels(picture.greys)
      : maskTintPixels(picture.greys)
    const shown = pixelsPicture(pixels, picture.width, picture.height)
    if (shown !== undefined) drawPlaced(drawn, shown, picture, frame, canvas)
  }, [picture, alone, frame, canvas])
  const backing = placedBacking(canvas)
  return (
    <div
      aria-hidden="true"
      data-slot="mask-view"
      data-view={alone ? 'alone' : 'tint'}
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

interface MaskViewSpaceProps {
  documentId: string
  target: MaskTarget
  alone: boolean
}

function MaskViewSpace({
  documentId,
  target,
  alone,
}: MaskViewSpaceProps): React.JSX.Element | null {
  const space = useStableValue(useMaskSpace(documentId, target))
  if (space === undefined) return null
  return (
    <MaskViewCanvas
      documentId={documentId}
      target={target}
      alone={alone}
      frame={space.frame}
      canvas={space.canvas}
    />
  )
}

/**
 * The mask being edited, over the picture (masks section 6): tinted red
 * where it hides, partly where grey, or shown alone as its greys. It shows
 * while the layer tools work on a mask, Quick Mask's selection included, and
 * is about the screen only: nothing of it is saved in the document.
 */
export function MaskViewLayer({
  documentId,
}: {
  documentId: string
}): React.JSX.Element | null {
  const target = useLayerTarget(documentId)
  const preview = usePreview(documentId)
  const alone = useUiStore((state) => state.maskAlone[documentId] ?? false)
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  if (target?.kind !== 'mask' || showOriginal || preview?.view !== undefined)
    return null
  return <MaskViewSpace documentId={documentId} target={target} alone={alone} />
}
