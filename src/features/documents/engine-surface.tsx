import { useLayoutEffect, useMemo, useRef } from 'react'

import type { ShownFrame } from '@/features/documents/document-render'
import { FrameImage } from '@/features/documents/frame-image'
import { tilesLayout, topTiles } from '@/features/documents/surface-layout'
import type { SurfaceLayout } from '@/features/documents/surface-layout'
import { cn } from '@/lib/utils'
import {
  surfaceShows,
  useEngineSurfaceStore,
} from '@/store/engine-surface-store'

const PERCENT = 100

function share(part: number, whole: number): string {
  return `${(part / whole) * PERCENT}%`
}

interface EngineSurfaceProps {
  /** The document or workflow whose picture this is the place of. */
  of: string
  /** Where the canvas lies over the picture: over its tiles on top. */
  layout: SurfaceLayout
  /** Whether the canvas shows those tiles now, so the page shows it. */
  visible: boolean
}

/**
 * The place of the engine's own canvas over a picture (decision 41 of the
 * browser preview to-do). While it is on the page it asks for the canvas,
 * which there is one of, and holds it once it is this picture's: laid over
 * the tiles on top and scaled as they are, so the engine's pixels land
 * where the tiles' would. The canvas only grows, so it is often bigger than
 * what it shows; the part past the tiles is cut off. It is kept out of
 * sight until the engine has drawn this layout on it.
 */
export function EngineSurface({
  of,
  layout,
  visible,
}: EngineSurfaceProps): React.JSX.Element {
  const place = useRef<HTMLDivElement>(null)
  const element = useEngineSurfaceStore((state) => state.element)
  const canvas = useEngineSurfaceStore((state) => state.canvas)
  const mine = useEngineSurfaceStore((state) => state.claims[0] === of)
  const { area, drawn } = layout

  useLayoutEffect(() => {
    const surface = useEngineSurfaceStore.getState()
    surface.claim(of)
    return () => {
      useEngineSurfaceStore.getState().release(of)
    }
  }, [of])

  useLayoutEffect(() => {
    const parent = place.current
    if (parent === null || element === undefined || !mine) return
    element.className = 'absolute top-0 left-0 max-w-none'
    parent.append(element)
    return () => {
      element.remove()
    }
  }, [element, mine])

  useLayoutEffect(() => {
    if (element === undefined || canvas === undefined) return
    element.style.width = share(canvas.width, area.width)
    element.style.height = share(canvas.height, area.height)
  }, [element, canvas, area.width, area.height])

  return (
    <div
      ref={place}
      aria-hidden="true"
      data-slot="picture-surface"
      className={cn('absolute overflow-hidden', !visible && 'invisible')}
      style={{
        left: share(area.left, drawn.width),
        top: share(area.top, drawn.height),
        width: share(area.width, drawn.width),
        height: share(area.height, drawn.height),
      }}
    />
  )
}

interface ScreenFrameImageProps {
  /** The document or workflow whose frames the browser picture store keeps. */
  of: string
  shown: ShownFrame
  /** What the picture is, for assistive technology. */
  name: string
  className?: string
}

/**
 * A picture the browser engine drew, where the engine's own canvas may show
 * it: the canvas of the document on screen. It is the frame's tiles with
 * the place of that canvas over them; while the engine's canvas shows the
 * tiles on top, the tiles under it are out of sight, since they are a frame
 * or more behind until the picture rests.
 */
export function ScreenFrameImage({
  of,
  shown,
  name,
  className,
}: ScreenFrameImageProps): React.JSX.Element {
  const layout = useMemo(() => tilesLayout(topTiles(shown)), [shown])
  const covered = useEngineSurfaceStore(
    (state) =>
      state.visible &&
      state.claims[0] === of &&
      state.canvas !== undefined &&
      surfaceShows(state, of, layout.key, shown.view),
  )
  return (
    <FrameImage
      of={of}
      shown={shown}
      name={name}
      className={className}
      covered={covered}
    >
      <EngineSurface of={of} layout={layout} visible={covered} />
    </FrameImage>
  )
}
