import { useEffect } from 'react'

import { useColourPickStore } from '@/features/colour/colour-pick'
import { samplePicture } from '@/features/colour/sample-colour'
import type { PictureSource } from '@/features/documents/picture-source'

interface ColourPickSurfaceProps {
  /** The picture shown, which a pick samples: an image, or the browser engine's own pixels. */
  picture: PictureSource
}

/**
 * Lies over a picture on screen and, while an eyedropper waits for a colour,
 * takes the next click and hands it the colour shown there. A see-through
 * spot gives nothing and the eyedropper keeps waiting; Escape stops it. Says
 * while it is on screen that there is a picture to pick from.
 */
export function ColourPickSurface({
  picture,
}: ColourPickSurfaceProps): React.JSX.Element | null {
  const waiting = useColourPickStore((state) => state.owner !== undefined)
  const addSurface = useColourPickStore((state) => state.addSurface)
  const finish = useColourPickStore((state) => state.finish)
  const cancel = useColourPickStore((state) => state.cancel)

  useEffect(() => addSurface(), [addSurface])

  useEffect(() => {
    if (!waiting) return
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key !== 'Escape') return
      event.stopPropagation()
      cancel()
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [waiting, cancel])

  if (!waiting) return null

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    const rect = event.currentTarget.getBoundingClientRect()
    if (rect.width === 0 || rect.height === 0) return
    const share = {
      x: (event.clientX - rect.left) / rect.width,
      y: (event.clientY - rect.top) / rect.height,
    }
    void samplePicture(picture, share).then((colour) => {
      if (colour !== undefined) finish(colour)
    })
  }

  return (
    <div
      role="application"
      aria-label="Pick a colour from the picture"
      aria-description="Click to pick the colour shown. Escape stops picking."
      data-slot="colour-pick-surface"
      className="pointer-events-auto absolute inset-0 z-10 cursor-crosshair touch-none"
      onPointerDown={handlePointerDown}
    />
  )
}
