import { create } from 'zustand'

import type {
  BrowserPlanned,
  EngineFrame,
  EnginePreview,
  PreviewStatus,
  ServerPicture,
} from '@/features/documents/document-render'
import type { LiveStroke } from '@/features/pipeline/plan/live-stroke'

type Keyed<T> = Readonly<Record<string, T | undefined>>

interface BrowserPictureStateData {
  /** The browser's plan of each document's shown picture. */
  browserPlans: Keyed<BrowserPlanned>
  /** The server's picture each document's engine picture starts from, when it starts from one. */
  serverPictures: Keyed<ServerPicture>
  /** What the browser engine shows for each document. */
  enginePreviews: Keyed<EnginePreview>
  /** The strokes drawn on each document and not yet in its plan, which the engine draws as they will be saved. */
  liveStrokes: Keyed<ReadonlyArray<LiveStroke>>
}

interface BrowserPictureStateActions {
  setBrowserPlan: (id: string, planned: BrowserPlanned) => void
  setServerPicture: (id: string, picture: ServerPicture) => void
  /** Shows what the engine drew, freeing the frame it replaces. */
  setEnginePreview: (id: string, preview: EnginePreview) => void
  /** Puts the strokes drawn and not yet saved on a document; none takes them away. */
  setLiveStrokes: (id: string, strokes: ReadonlyArray<LiveStroke>) => void
  /** Says the picture is being drawn, or could not be, keeping the frame on screen. */
  setEngineStatus: (id: string, status: PreviewStatus, error?: string) => void
  /** Drops everything drawn for a document, freeing its frame. */
  forgetPictures: (id: string) => void
  /** Drops everything, freeing every frame. */
  forgetAllPictures: () => void
}

export type BrowserPictureState = BrowserPictureStateData &
  BrowserPictureStateActions

export const INITIAL_BROWSER_PICTURE_STATE: Readonly<BrowserPictureStateData> =
  {
    browserPlans: {},
    serverPictures: {},
    enginePreviews: {},
    liveStrokes: {},
  }

function without<T>(
  record: Keyed<T>,
  id: string,
): Record<string, T | undefined> {
  const { [id]: _removed, ...rest } = record
  return rest
}

/** Closes the tile frames of a preview, but those the frame replacing it keeps showing. */
function freeFrame(
  preview: EnginePreview | undefined,
  next?: EngineFrame,
): void {
  const kept = new Set(next?.bitmaps.values())
  for (const bitmap of preview?.frame?.bitmaps.values() ?? []) {
    if (!kept.has(bitmap)) bitmap.close()
  }
}

/**
 * The pictures the browser plans and draws for the canvas (sections 3 and 4
 * of the browser preview to-do). It owns each frame's tile bitmaps: a tile
 * is closed when a frame that does not keep it replaces its frame, or its
 * document is forgotten, so GPU and image memory is never left behind.
 */
export const useBrowserPictureStore = create<BrowserPictureState>()(
  (set, get) => ({
    ...INITIAL_BROWSER_PICTURE_STATE,
    setBrowserPlan: (id, planned) => {
      set(({ browserPlans }) => ({
        browserPlans: { ...browserPlans, [id]: planned },
      }))
    },
    setServerPicture: (id, picture) => {
      set(({ serverPictures }) => ({
        serverPictures: { ...serverPictures, [id]: picture },
      }))
    },
    setEnginePreview: (id, preview) => {
      const before = get().enginePreviews[id]
      if (before?.frame !== undefined && before.frame !== preview.frame) {
        freeFrame(before, preview.frame)
      }
      set(({ enginePreviews }) => ({
        enginePreviews: { ...enginePreviews, [id]: preview },
      }))
    },
    setLiveStrokes: (id, strokes) => {
      set(({ liveStrokes }) => ({
        liveStrokes:
          strokes.length === 0
            ? without(liveStrokes, id)
            : { ...liveStrokes, [id]: strokes },
      }))
    },
    setEngineStatus: (id, status, error) => {
      set(({ enginePreviews }) => {
        const before = enginePreviews[id]
        const next: EnginePreview = {
          status,
          ...(before?.frame === undefined ? {} : { frame: before.frame }),
          ...(error === undefined ? {} : { error }),
        }
        return { enginePreviews: { ...enginePreviews, [id]: next } }
      })
    },
    forgetPictures: (id) => {
      freeFrame(get().enginePreviews[id])
      set((state) => ({
        browserPlans: without(state.browserPlans, id),
        serverPictures: without(state.serverPictures, id),
        enginePreviews: without(state.enginePreviews, id),
        liveStrokes: without(state.liveStrokes, id),
      }))
    },
    forgetAllPictures: () => {
      for (const preview of Object.values(get().enginePreviews)) {
        freeFrame(preview)
      }
      set(INITIAL_BROWSER_PICTURE_STATE)
    },
  }),
)
