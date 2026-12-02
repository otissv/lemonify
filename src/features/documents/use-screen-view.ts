import { useMemo } from 'react'
import { useDebounce } from 'use-debounce'

import type { ScreenView } from '@/features/documents/screen-tiles'
import { clampViewport, initialViewport } from '@/features/viewport/viewport'
import { useUiStore } from '@/store/ui-store'

/** How long zooming and panning rest before the engine draws for the new view. */
export const SCREEN_SETTLE_MS = 120

/**
 * How the canvas shows a document's picture, for the engine to draw the
 * tiles on screen at the resolution they are shown at (decisions 27 and 28
 * of the browser preview to-do). It follows the view once zooming and
 * panning rest, so a gesture does not start a drawing at every move;
 * meanwhile the tiles drawn already are scaled with the view. Undefined
 * until the canvas's window is measured.
 */
export function useScreenView(documentId: string): ScreenView | undefined {
  const frame = useUiStore((state) => state.viewFrames[documentId])
  const stored = useUiStore((state) => state.viewports[documentId])
  const screen = useMemo(
    () =>
      frame === undefined
        ? undefined
        : {
            frame,
            viewport: clampViewport(stored ?? initialViewport(frame), frame),
          },
    [frame, stored],
  )
  const [settled] = useDebounce(screen, SCREEN_SETTLE_MS)
  return settled
}
