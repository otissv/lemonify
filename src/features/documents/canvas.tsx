import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from 'react'

import { PictureImage } from '@/features/documents/picture-image'
import {
  PictureSourceKind,
  pictureSourceId,
} from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'

import { usePixelRatio } from '@/features/viewport/use-pixel-ratio'
import { useViewport } from '@/features/viewport/use-viewport'
import { useViewportGestures } from '@/features/viewport/use-viewport-gestures'
import { pictureTransform, visibleRect } from '@/features/viewport/viewport'
import { cn } from '@/lib/utils'
import { useCursorStore } from '@/store/cursor-store'
import { useUiStore } from '@/store/ui-store'

interface CanvasProps {
  id: string
  /** The picture: an image the browser loads, or a frame the browser engine drew. */
  picture: PictureSource
  name: string
  /** The picture's size in its own pixels, which a preview shrunk to be shown does not have, so 100% is one of these pixels to one screen pixel. */
  width: number
  height: number
  /** Drawn on the picture, moving and zooming with it; shown only while the picture is the one it was made for. */
  overlay?: React.ReactNode
}

interface Shown {
  picture: PictureSource
  /** The picture's size in its own pixels. */
  width: number
  height: number
  /** The picture has loaded, so nothing transparent is mistaken for it still arriving. */
  loaded: boolean
}

interface Size {
  width: number
  height: number
}

/** From this percentage of the picture's own pixels, pixels are shown as squares instead of smoothed. */
const PIXEL_PERCENT = 400

function pixels(value: string): number {
  const parsed = Number.parseFloat(value)
  return Number.isFinite(parsed) ? parsed : 0
}

/**
 * What the canvas shows now: a frame the browser engine drew in the render it
 * arrives, as it needs nothing loaded, so the overlay on it stays on and a
 * tool in use keeps what it holds; an image once it has loaded, the last
 * picture until then. A frame arrives here only when its layout changes;
 * what its tiles show they draw themselves (decision 41 of the browser
 * preview to-do).
 */
function shownNow(
  picture: PictureSource,
  width: number,
  height: number,
  shown: Shown,
): Shown {
  if (picture.kind !== PictureSourceKind.Frame) return shown
  return { picture, width, height, loaded: true }
}

/** The room inside an element's padding, which is where the picture is fitted, so the handles of an overlay on its edge are not cut off. */
function measure(element: HTMLElement): Size {
  const box = element.getBoundingClientRect()
  const style = getComputedStyle(element)
  return {
    width: box.width - pixels(style.paddingLeft) - pixels(style.paddingRight),
    height: box.height - pixels(style.paddingTop) - pixels(style.paddingBottom),
  }
}

/** The size of an element, kept up to date as the window or the layout changes. */
function useElementSize(ref: React.RefObject<HTMLElement | null>): Size {
  const [size, setSize] = useState<Size>({ width: 0, height: 0 })
  useLayoutEffect(() => {
    const element = ref.current
    if (!element) return
    const update = (): void => {
      const next = measure(element)
      setSize((current) =>
        current.width === next.width && current.height === next.height
          ? current
          : next,
      )
    }
    update()
    const observer = new ResizeObserver(update)
    observer.observe(element)
    return () => {
      observer.disconnect()
    }
  }, [ref])
  return size
}

/**
 * The picture on a checkerboard that is exactly as big as the picture, so
 * transparency shows against it and nothing around the picture is mistaken
 * for part of it. The box is laid out at the picture's own size in pixels and
 * scaled by the zoom, as in an image editor, and since the zoom stays put
 * when an edit changes the picture's size, a smaller picture looks smaller. When a new render
 * arrives the old picture, at its own size, stays until the new one has
 * loaded, so the checkerboard never flashes between renders; a frame the
 * browser engine drew is ready at once, as are the tiles drawn sharper for a
 * new view of the same picture.
 *
 * It can be zoomed in and moved around, by wheel, drag, pinch, keys, or the
 * zoom control and Navigator panel, which all change one view per document.
 * Zooming scales the box about its middle and moves it, so the picture is
 * never loaded or laid out again.
 */
export function Canvas({
  id,
  picture,
  name,
  width,
  height,
  overlay,
}: CanvasProps): React.JSX.Element {
  const [shown, setShown] = useState<Shown>({
    picture,
    width,
    height,
    loaded: picture.kind === PictureSourceKind.Frame,
  })
  const displayed = shownNow(picture, width, height, shown)
  const pictureId = pictureSourceId(picture)
  const shownId = pictureSourceId(displayed.picture)
  const windowRef = useRef<HTMLDivElement>(null)
  const size = useElementSize(windowRef)
  const gestures = useViewportGestures(windowRef, id)
  const setViewFrame = useUiStore((state) => state.setViewFrame)
  const pixelRatio = usePixelRatio()
  const { viewport, frame, percent } = useViewport(id)
  const pictureFrame =
    picture.kind === PictureSourceKind.Frame ? picture.shown : undefined

  useEffect(() => {
    if (size.width === 0 || size.height === 0) return
    setViewFrame(id, {
      viewWidth: size.width,
      viewHeight: size.height,
      pictureWidth: displayed.width,
      pictureHeight: displayed.height,
      pixelRatio,
    })
  }, [
    id,
    size.width,
    size.height,
    displayed.width,
    displayed.height,
    pixelRatio,
    setViewFrame,
  ])

  // biome-ignore lint/correctness/useExhaustiveDependencies: the ids and the frame say when the picture changed; the picture object is read with them
  useEffect(() => {
    if (picture.kind === PictureSourceKind.Frame) {
      setShown((current) =>
        current.picture.kind === PictureSourceKind.Frame &&
        current.picture.shown === picture.shown &&
        current.width === width &&
        current.height === height
          ? current
          : { picture, width, height, loaded: true },
      )
      return
    }
    if (pictureId === shownId) {
      if (width === shown.width && height === shown.height) return
      setShown((current) => ({ ...current, width, height }))
      return
    }
    const next = new Image()
    next.onload = () => {
      setShown({ picture, width, height, loaded: true })
    }
    next.src = picture.url
    return () => {
      next.onload = null
    }
  }, [
    pictureId,
    shownId,
    pictureFrame,
    shown.width,
    shown.height,
    width,
    height,
  ])

  const moveCursor = useCursorStore((state) => state.moveTo)
  const leaveCursor = useCursorStore((state) => state.leave)

  const handleCursorMove = useCallback(
    (event: React.PointerEvent<HTMLDivElement>): void => {
      const rect = event.currentTarget.getBoundingClientRect()
      if (rect.width === 0 || rect.height === 0) return
      moveCursor(id, {
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height,
      })
    },
    [id, moveCursor],
  )

  const handleCursorLeave = useCallback((): void => {
    leaveCursor(id)
  }, [id, leaveCursor])

  useEffect(() => () => leaveCursor(id), [id, leaveCursor])

  const handleLoad = useCallback((): void => {
    setShown((current) => ({ ...current, loaded: true }))
  }, [])

  const transform = frame ? pictureTransform(viewport, frame) : undefined
  const visible = frame ? visibleRect(viewport, frame) : undefined
  const movable =
    visible !== undefined && (visible.width < 1 || visible.height < 1)
  const pixelated =
    percent !== undefined && percent >= PIXEL_PERCENT && displayed.loaded

  return (
    <div className="relative size-full">
      <div
        ref={windowRef}
        role="application"
        // biome-ignore lint/a11y/noNoninteractiveTabindex: the canvas is a pannable surface with its own keys
        tabIndex={0}
        aria-label="Canvas"
        aria-description="Scroll to move the picture, Ctrl or Cmd and scroll to zoom. Plus and minus zoom, zero fits, one shows actual pixels, two shows screen size, arrow keys move."
        data-slot="canvas-window"
        className={cn(
          '@container flex size-full touch-none p-2 items-center justify-center overflow-hidden outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:ring-inset',
          movable && 'cursor-grab active:cursor-grabbing',
        )}
        {...gestures}
      >
        <div
          data-slot="canvas"
          className={cn(
            'relative shrink-0',
            displayed.loaded && 'bg-checkerboard',
          )}
          style={{
            width: displayed.width,
            height: displayed.height,
            transform,
          }}
          onPointerMoveCapture={handleCursorMove}
          onPointerLeave={handleCursorLeave}
        >
          <PictureImage
            picture={displayed.picture}
            name={name}
            className={cn(
              'size-full object-contain select-none',
              pixelated && '[image-rendering:pixelated]',
            )}
            onLoad={handleLoad}
            engineCanvas
          />
          {shownId === pictureId && displayed.loaded && overlay}
        </div>
      </div>
    </div>
  )
}
