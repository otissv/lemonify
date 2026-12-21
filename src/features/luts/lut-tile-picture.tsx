import { useContext, useEffect, useRef, useState } from 'react'

import { LUT_TILE_SIZE } from '@/features/luts/lut-tile'
import { LutTileSourceContext } from '@/features/luts/lut-tile-source'
import { lutUrl } from '@/features/luts/lut-url'
import { useOnScreen } from '@/lib/use-on-screen'

const NO_CONTEXT = 'The canvas has no 2D context.'

function draw(
  canvas: HTMLCanvasElement,
  pixels: Uint8ClampedArray<ArrayBuffer>,
): void {
  const context = canvas.getContext('2d')
  if (context === null) throw new Error(NO_CONTEXT)
  context.putImageData(
    new ImageData(pixels, LUT_TILE_SIZE, LUT_TILE_SIZE),
    0,
    0,
  )
}

/**
 * A LUT shown on the picture of the `LutTileSourceContext` above, drawn once
 * the tile is on the screen and again when the picture changes; one that
 * leaves the screen before it is drawn is not drawn at all.
 */
export function LutTilePicture({
  lutId,
}: {
  lutId: string
}): React.JSX.Element {
  const source = useContext(LutTileSourceContext)
  const canvas = useRef<HTMLCanvasElement>(null)
  const onScreen = useOnScreen(canvas)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    const element = canvas.current
    if (!onScreen || source === undefined || element === null) return
    const controller = new AbortController()
    setFailed(false)
    source.client
      .tile(lutUrl(lutId), controller.signal)
      .then((pixels) => draw(element, pixels))
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true)
      })
    return () => controller.abort()
  }, [onScreen, source, lutId])

  return (
    <div aria-hidden="true" className="relative aspect-square w-full bg-muted">
      <canvas
        ref={canvas}
        width={LUT_TILE_SIZE}
        height={LUT_TILE_SIZE}
        className="size-full"
      />
      {failed && (
        <span className="absolute inset-0 grid place-items-center text-caption text-muted-foreground">
          No preview
        </span>
      )}
    </div>
  )
}
