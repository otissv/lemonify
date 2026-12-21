import { useCallback, useEffect, useMemo, useRef } from 'react'
import type { Dispatch, SetStateAction } from 'react'

import { useBrowserPlanned } from '@/features/documents/use-browser-plan'
import { drawsLive, isSavedIn } from '@/features/pipeline/plan/live-stroke'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'
import {
  drawsInBrowser,
  useEngineStatus,
} from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'

/** A stroke tool's strokes as the engine draws them. */
export interface EngineStrokes {
  /** Whether the engine draws them all, so the tool needs no rough line of its own. */
  draws: boolean
  /** Puts the strokes on the document as they are now, after one of them grew in place: a pen move, which React is not told of. */
  changed: () => void
}

function liveOf<T extends { live: LiveStroke }>(
  strokes: ReadonlyArray<T>,
): LiveStroke[] {
  return strokes.map((stroke) => stroke.live)
}

/**
 * Has the browser engine draw a stroke tool's strokes, drawn and not yet in
 * the plan, as they will be saved (section 5.2 of the browser preview to-do):
 * it puts them on the document while the tool is on the canvas, lets each go
 * once the plan the engine draws has it saved, and answers whether the
 * engine draws them all. The strokes go to the browser picture store, which
 * the engine drawing reads them from: when there are more or fewer of them,
 * and whenever the tool says one `changed` (decision 41).
 */
export function useEngineStrokes<T extends { live: LiveStroke }>(
  documentId: string,
  strokes: ReadonlyArray<T>,
  setStrokes: Dispatch<SetStateAction<ReadonlyArray<T>>>,
): EngineStrokes {
  const browser = drawsInBrowser(useEngineStatus())
  const plan = useBrowserPlanned(documentId)?.plan
  const latest = useRef(strokes)
  const live = useMemo(() => liveOf(strokes), [strokes])

  useEffect(() => {
    latest.current = strokes
    useBrowserPictureStore.getState().setLiveStrokes(documentId, live)
  }, [documentId, strokes, live])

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

  const changed = useCallback((): void => {
    useBrowserPictureStore
      .getState()
      .setLiveStrokes(documentId, liveOf(latest.current))
  }, [documentId])

  return {
    draws: browser && plan !== undefined && drawsLive(plan, live),
    changed,
  }
}
