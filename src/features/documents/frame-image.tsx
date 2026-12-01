import { useLayoutEffect, useRef } from 'react'

import type { EngineFrame } from '@/features/documents/document-render'
import { cn } from '@/lib/utils'

interface FrameImageProps {
  frame: EngineFrame
  /** What the picture is, for assistive technology. */
  name: string
  className?: string
}

/** A closed bitmap has no pixels left to draw; a newer frame replaced it. */
function isClosed(bitmap: ImageBitmap): boolean {
  return bitmap.width === 0 || bitmap.height === 0
}

/**
 * A picture the browser engine drew, on a canvas element of the frame's own
 * size, which the page scales like an image. The frame is copied onto it, so
 * the same frame can be shown in several places, such as the canvas and the
 * Navigator.
 */
export function FrameImage({
  frame,
  name,
  className,
}: FrameImageProps): React.JSX.Element {
  const ref = useRef<HTMLCanvasElement>(null)

  useLayoutEffect(() => {
    const element = ref.current
    const { bitmap } = frame
    if (element === null || isClosed(bitmap)) return
    element.width = bitmap.width
    element.height = bitmap.height
    const context = element.getContext('2d')
    if (context === null) return
    context.clearRect(0, 0, bitmap.width, bitmap.height)
    context.drawImage(bitmap, 0, 0)
  }, [frame])

  return (
    <canvas
      ref={ref}
      role="img"
      aria-label={name}
      data-slot="picture"
      data-picture-key={frame.key}
      className={cn('select-none', className)}
    />
  )
}
