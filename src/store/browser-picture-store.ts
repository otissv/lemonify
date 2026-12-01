import { create } from 'zustand'

import type {
  BrowserPlanned,
  EnginePreview,
  PreviewStatus,
  ServerPicture,
} from '@/features/documents/document-render'

type Keyed<T> = Readonly<Record<string, T | undefined>>

interface BrowserPictureStateData {
  /** The browser's plan of each document's shown picture. */
  browserPlans: Keyed<BrowserPlanned>
  /** The server's picture each document's engine picture starts from, when it starts from one. */
  serverPictures: Keyed<ServerPicture>
  /** What the browser engine shows for each document. */
  enginePreviews: Keyed<EnginePreview>
}

interface BrowserPictureStateActions {
  setBrowserPlan: (id: string, planned: BrowserPlanned) => void
  setServerPicture: (id: string, picture: ServerPicture) => void
  /** Shows what the engine drew, freeing the frame it replaces. */
  setEnginePreview: (id: string, preview: EnginePreview) => void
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
  }

function without<T>(
  record: Keyed<T>,
  id: string,
): Record<string, T | undefined> {
  const { [id]: _removed, ...rest } = record
  return rest
}

function freeFrame(preview: EnginePreview | undefined): void {
  preview?.frame?.bitmap.close()
}

/**
 * The pictures the browser plans and draws for the canvas (sections 3 and 4
 * of the browser preview to-do). It owns each frame's bitmap: a frame is
 * closed when another replaces it or its document is forgotten, so GPU and
 * image memory is never left behind.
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
        freeFrame(before)
      }
      set(({ enginePreviews }) => ({
        enginePreviews: { ...enginePreviews, [id]: preview },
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
