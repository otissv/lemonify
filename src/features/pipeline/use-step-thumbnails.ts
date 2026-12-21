import { useEffect } from 'react'

import { refreshThumbnails } from '@/features/documents/document-render-sync'
import type {
  DocumentThumbnails,
  EngineThumbnails,
  ServerThumbnailAsk,
  ThumbnailId,
} from '@/features/documents/document-render'
import { ThumbnailFrom } from '@/features/documents/document-render'
import { thumbnailImageUrl } from '@/features/documents/image-urls'
import type { PictureAddress } from '@/features/documents/image-urls'
import type { PictureSize } from '@/features/pipeline/canvas'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import {
  drawsInBrowser,
  useEngineStatus,
} from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { useLibraryStore } from '@/store/library-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'

export const THUMBNAIL_DELAY_MS = 300

/** A step's small picture as the step list shows it: its address, and the size in its own pixels of what it shows, once there is one. */
export type ShownThumbnail = ThumbnailId & {
  url?: string
  size?: PictureSize
}

function serverShown(
  thumbnailUrl: PictureAddress,
  { stepId, before, key, size }: DocumentThumbnails[number],
): ShownThumbnail {
  return {
    stepId,
    ...(before === undefined ? {} : { before }),
    ...(key === null ? {} : { url: thumbnailUrl(key) }),
    ...(size === undefined ? {} : { size }),
  }
}

/**
 * The small picture of each step of a document, or node of a workflow
 * diagram (decisions 12, 36 and 37 of the browser preview to-do): the
 * engine's while one draws it, the server's only for a step with no browser
 * version, and every one the server's while the server previews draw.
 * `thumbnailUrl` says where the server's small pictures are read.
 */
export function shownThumbnails(
  thumbnailUrl: PictureAddress,
  server: DocumentThumbnails | undefined,
  engine: EngineThumbnails | undefined,
): ShownThumbnail[] {
  if (engine === undefined) {
    return (server ?? []).map((thumbnail) =>
      serverShown(thumbnailUrl, thumbnail),
    )
  }
  const shown: ShownThumbnail[] = []
  for (const { stepId, before, from, picture } of engine.thumbnails) {
    const id = before === undefined ? { stepId } : { stepId, before }
    if (from === ThumbnailFrom.Engine) {
      shown.push(
        picture === undefined
          ? id
          : { ...id, url: picture.url, size: picture.size },
      )
      continue
    }
    const made =
      from === ThumbnailFrom.Server
        ? server?.find(
            (each) => each.stepId === stepId && each.before === before,
          )
        : undefined
    shown.push(made === undefined ? id : serverShown(thumbnailUrl, made))
  }
  return shown
}

/** The engine's small pictures of a document or workflow while an engine draws; undefined while the server previews draw. */
export function useEngineThumbnailsShown(
  id: string,
): EngineThumbnails | undefined {
  const drawing = drawsInBrowser(useEngineStatus())
  const engine = useBrowserPictureStore((state) => state.engineThumbnails[id])
  return drawing ? engine : undefined
}

/** The small picture of each of a document's steps, as the step list shows them. */
export function useShownThumbnails(documentId: string): ShownThumbnail[] {
  const server = usePipelineStore((state) => state.thumbnails[documentId])
  const engine = useEngineThumbnailsShown(documentId)
  return shownThumbnails(
    (key) => thumbnailImageUrl(documentId, key),
    server,
    engine,
  )
}

/** The size in its own pixels of the picture a step acts on, from its small before picture once that is made. */
export function usePictureSizeBefore(
  documentId: string,
  stepId: string | undefined,
): PictureSize | undefined {
  const shown = useShownThumbnails(documentId)
  if (stepId === undefined) return undefined
  return shown.find(
    (thumbnail) => thumbnail.stepId === stepId && thumbnail.before === true,
  )?.size
}

/**
 * What to ask the server for, for a document whose canvas is open: nothing
 * while the engine starts, then what the engine leaves to it once the engine
 * has planned the small pictures, or every picture when no engine starts.
 * For a document whose canvas is not open, every picture.
 */
export function useServerAsk(documentId: string): {
  ask: ServerThumbnailAsk | undefined
  waiting: boolean
} {
  const status = useEngineStatus()
  const open = useBrowserPictureStore(
    (state) => state.thumbnailDocuments[documentId] === true,
  )
  const engine = useBrowserPictureStore(
    (state) => state.engineThumbnails[documentId],
  )
  if (!open || status === EngineStatus.Server) {
    return { ask: undefined, waiting: false }
  }
  if (!drawsInBrowser(status)) return { ask: undefined, waiting: true }
  return { ask: engine?.ask, waiting: engine === undefined }
}

export function asksNothing(ask: ServerThumbnailAsk | undefined): boolean {
  return (
    ask !== undefined &&
    ask.stepIds.length === 0 &&
    ask.beforeStepIds.length === 0 &&
    ask.tileStepIds.length === 0
  )
}

/**
 * Keeps the server's small pictures of a document's steps up to date while
 * `active` (its steps are shown): asks for them shortly after the server has
 * confirmed the latest change, and again when an AI step has run, since a
 * result makes later steps showable, or something its layers use changed.
 * While an engine draws the document's canvas, only what the engine leaves
 * to the server is asked for (decisions 12 and 36 of the browser preview
 * to-do), and nothing when it draws every picture.
 */
export function useStepThumbnails(documentId: string, active: boolean): void {
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const resultsVersion = useLibraryStore((state) => state.resultsVersion)
  const settled = session !== undefined && session.pending.length === 0
  const revision = session?.confirmed.revision
  const pictureVersion = usePipelineStore(
    (state) => state.pictureVersions[documentId],
  )
  const hasSteps = (session?.confirmed.pipeline.steps.length ?? 0) > 0
  const { ask, waiting } = useServerAsk(documentId)
  const askKey = ask === undefined ? undefined : JSON.stringify(ask)

  // biome-ignore lint/correctness/useExhaustiveDependencies: the revision, results, a change to what layers use and a change to what the engine leaves to the server make the thumbnails ask again
  useEffect(() => {
    if (!active || !settled || !hasSteps || waiting || asksNothing(ask)) return
    const controller = new AbortController()
    const timer = setTimeout(() => {
      void refreshThumbnails(documentId, ask, controller.signal)
    }, THUMBNAIL_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [
    documentId,
    active,
    settled,
    hasSteps,
    revision,
    resultsVersion,
    pictureVersion,
    waiting,
    askKey,
  ])
}
