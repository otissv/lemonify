import { create } from 'zustand'

import type {
  BrowserPlanned,
  EngineFrame,
  EnginePreview,
  EngineThumbnails,
  PreviewStatus,
  ServerPicture,
  ThumbnailTiles,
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
  /** The small pictures of each document's steps while the engine draws its canvas (decision 12). */
  engineThumbnails: Keyed<EngineThumbnails>
  /** The server's pictures as tiles the engine draws each document's small pictures on (decision 36). */
  thumbnailTiles: Keyed<ReadonlyArray<ThumbnailTiles>>
  /** The documents whose canvas is open, whose small pictures the engine draws once one runs. */
  thumbnailDocuments: Keyed<true>
}

interface BrowserPictureStateActions {
  setBrowserPlan: (id: string, planned: BrowserPlanned) => void
  setServerPicture: (id: string, picture: ServerPicture) => void
  /** Shows what the engine drew, freeing the frame it replaces. */
  setEnginePreview: (id: string, preview: EnginePreview) => void
  /** Puts the strokes drawn and not yet saved on a document; none takes them away. */
  setLiveStrokes: (id: string, strokes: ReadonlyArray<LiveStroke>) => void
  /** Shows the small pictures given, revoking the URLs of those they replace and do not keep. */
  setEngineThumbnails: (id: string, thumbnails: EngineThumbnails) => void
  setThumbnailTiles: (id: string, tiles: ReadonlyArray<ThumbnailTiles>) => void
  /** Says the document's canvas is open, so the engine draws its small pictures. */
  openThumbnails: (id: string) => void
  /** Says the document's canvas closed, revoking the URLs of the small pictures the engine drew for it. */
  closeThumbnails: (id: string) => void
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
    engineThumbnails: {},
    thumbnailTiles: {},
    thumbnailDocuments: {},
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

/** Revokes the URLs of small pictures, but those the ones replacing them keep showing. */
function freeThumbnails(
  thumbnails: EngineThumbnails | undefined,
  next?: EngineThumbnails,
): void {
  const kept = new Set<string>()
  for (const { picture } of next?.thumbnails ?? []) {
    if (picture !== undefined) kept.add(picture.url)
  }
  const revoked = new Set<string>()
  for (const { picture } of thumbnails?.thumbnails ?? []) {
    if (picture === undefined) continue
    if (kept.has(picture.url) || revoked.has(picture.url)) continue
    revoked.add(picture.url)
    URL.revokeObjectURL(picture.url)
  }
}

/**
 * The pictures the browser plans and draws for the canvas (sections 3 and 4
 * of the browser preview to-do), and the small pictures of the steps
 * (section 7). It owns each frame's tile bitmaps and each small picture's
 * object URL: a tile is closed, and a URL revoked, when what replaces it
 * does not keep it, or its document is forgotten, so GPU and image memory is
 * never left behind.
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
    setEngineThumbnails: (id, thumbnails) => {
      freeThumbnails(get().engineThumbnails[id], thumbnails)
      set(({ engineThumbnails }) => ({
        engineThumbnails: { ...engineThumbnails, [id]: thumbnails },
      }))
    },
    setThumbnailTiles: (id, tiles) => {
      set(({ thumbnailTiles }) => ({
        thumbnailTiles: { ...thumbnailTiles, [id]: tiles },
      }))
    },
    openThumbnails: (id) => {
      set(({ thumbnailDocuments }) => ({
        thumbnailDocuments: { ...thumbnailDocuments, [id]: true },
      }))
    },
    closeThumbnails: (id) => {
      freeThumbnails(get().engineThumbnails[id])
      set((state) => ({
        engineThumbnails: without(state.engineThumbnails, id),
        thumbnailTiles: without(state.thumbnailTiles, id),
        thumbnailDocuments: without(state.thumbnailDocuments, id),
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
      freeThumbnails(get().engineThumbnails[id])
      set((state) => ({
        browserPlans: without(state.browserPlans, id),
        serverPictures: without(state.serverPictures, id),
        enginePreviews: without(state.enginePreviews, id),
        liveStrokes: without(state.liveStrokes, id),
        engineThumbnails: without(state.engineThumbnails, id),
        thumbnailTiles: without(state.thumbnailTiles, id),
        thumbnailDocuments: without(state.thumbnailDocuments, id),
      }))
    },
    forgetAllPictures: () => {
      const state = get()
      for (const preview of Object.values(state.enginePreviews)) {
        freeFrame(preview)
      }
      for (const thumbnails of Object.values(state.engineThumbnails)) {
        freeThumbnails(thumbnails)
      }
      set(INITIAL_BROWSER_PICTURE_STATE)
    },
  }),
)
