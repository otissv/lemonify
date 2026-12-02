import { useEffect, useMemo } from 'react'
import type { Dispatch, SetStateAction } from 'react'

import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import { drawsLive, isSavedIn } from '@/features/pipeline/plan/live-stroke'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'
import {
  drawsInBrowser,
  useEngineStatus,
} from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

/**
 * Has the browser engine draw a stroke tool's strokes, drawn and not yet in
 * the plan, as they will be saved (section 5.2 of the browser preview to-do):
 * it puts them on the document while the tool is on the canvas, lets each go
 * once the plan the engine draws has it saved, and answers whether the
 * engine draws them all, so the tool needs no rough line of its own.
 */
export function useEngineStrokes<T extends { live: LiveStroke }>(
  documentId: string,
  strokes: ReadonlyArray<T>,
  setStrokes: Dispatch<SetStateAction<ReadonlyArray<T>>>,
): boolean {
  const browser = drawsInBrowser(useEngineStatus())
  const plan = useBrowserPlanned(documentId)?.plan
  const live = useMemo(() => strokes.map((stroke) => stroke.live), [strokes])

  useEffect(() => {
    useBrowserPictureStore.getState().setLiveStrokes(documentId, live)
  }, [documentId, live])

  useEffect(
    () => () => {
      useBrowserPictureStore.getState().setLiveStrokes(documentId, [])
    },
    [documentId],
  )

  useEffect(() => {
    if (!browser || plan === undefined) return
    setStrokes((current) => {
      const kept = current.filter((stroke) => !isSavedIn(plan, stroke.live))
      return kept.length === current.length ? current : kept
    })
  }, [browser, plan, setStrokes])

  return browser && plan !== undefined && drawsLive(plan, live)
}
