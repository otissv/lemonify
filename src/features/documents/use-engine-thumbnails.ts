import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useMemo } from 'react'

import { bitmapUrl } from '@/features/documents/bitmap-url'
import { THUMBNAIL_DELAY_MS } from '@/features/documents/document-picture-queries'
import type {
  EngineThumbnail,
  EngineThumbnails,
  ServerPicture,
  ThumbnailTiles,
} from '@/features/documents/document-render'
import {
  PreviewStatus,
  ThumbnailFrom,
} from '@/features/documents/document-render'
import {
  planThumbnails,
  serverAskOf,
  serverThumbnails,
} from '@/features/documents/engine-thumbnails'
import type { PlannedThumbnail } from '@/features/documents/engine-thumbnails'
import { documentPictureUrl } from '@/features/documents/image-urls'
import type { PictureAddress } from '@/features/documents/image-urls'
import { enginePictures } from '@/features/documents/picture-loader'
import { planLookups } from '@/features/documents/plan-lookups'
import { drawThumbnails } from '@/features/documents/thumbnail-drawing'
import type {
  BitmapUrl,
  ThumbnailDrawInput,
} from '@/features/documents/thumbnail-drawing'
import { useServerTiles } from '@/features/documents/tile-queries'
import { useInputsVersion } from '@/features/documents/use-browser-plan'
import { shownPipeline } from '@/features/pipeline/pipeline-session'
import { useServerThumbnails } from '@/features/pipeline/use-step-thumbnails'
import type { RenderEngineClient } from '@/features/render-engine/render-engine-client'
import { renderEngine } from '@/features/render-engine/use-render-engine'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { documentSession, usePipelineStore } from '@/store/pipeline-store'

/** The server's pictures as tiles the engine may start a small picture on: those its thumbnail job kept, and the one the canvas starts on. */
export function startTiles(
  kept: ReadonlyArray<ThumbnailTiles> | undefined,
  canvas: ServerPicture | undefined,
): ThumbnailTiles[] {
  const tiles = [...(kept ?? [])]
  const { status, throughStepId, key, size } = canvas ?? {}
  if (
    status === PreviewStatus.Ready &&
    throughStepId !== undefined &&
    key !== undefined &&
    size !== undefined
  ) {
    tiles.push({ stepId: throughStepId, key, size })
  }
  return tiles
}

/** The planned pictures, each keeping the picture it shows now, for when the engine could not draw them. */
function keptPictures(
  planned: ReadonlyArray<PlannedThumbnail>,
  shown: ReadonlyArray<EngineThumbnail> | undefined,
): EngineThumbnail[] {
  return planned.map(({ stepId, before, from }) => {
    const id = before === undefined ? { stepId } : { stepId, before }
    const last =
      from === ThumbnailFrom.Engine
        ? shown?.find(
            (each) => each.stepId === stepId && each.before === before,
          )?.picture
        : undefined
    return last === undefined ? { ...id, from } : { ...id, from, picture: last }
  })
}

/** Revokes the URLs of pictures drawn for nothing: those the pictures shown now do not have. */
function revokeUnshown(
  drawn: ReadonlyArray<EngineThumbnail>,
  shown: ReadonlyArray<EngineThumbnail> | undefined,
): void {
  const kept = new Set<string>()
  for (const { picture } of shown ?? []) if (picture) kept.add(picture.url)
  for (const { picture } of drawn) {
    if (picture !== undefined && !kept.has(picture.url)) {
      URL.revokeObjectURL(picture.url)
    }
  }
}

/** The pictures drawn, or those shown now kept when the engine could not draw them; undefined when they are no longer wanted. */
async function drawnOrKept(
  input: ThumbnailDrawInput,
  client: RenderEngineClient,
  toUrl: BitmapUrl,
  signal: AbortSignal,
): Promise<EngineThumbnail[] | undefined> {
  try {
    return await drawThumbnails(input, client, enginePictures, toUrl, signal)
  } catch {
    return signal.aborted ? undefined : keptPictures(input.planned, input.shown)
  }
}

/** The small pictures of one document or workflow: how the browser plans them, and who draws them all when it cannot. */
export interface ThumbnailTarget {
  /** The document or workflow, which the pictures are kept under. */
  id: string
  /** Where the server's pictures the engine starts on are read. */
  pictureUrl: PictureAddress
  plan: () => Promise<PlannedThumbnail[]>
  /** Every picture left to the server, for when the browser cannot plan them. */
  allFromServer: () => EngineThumbnails
}

/** Plans and draws the small pictures and shows them; when they cannot be planned in the browser, every one is left to the server. */
export async function drawThumbnailsFor(
  target: ThumbnailTarget,
  tiles: ReadonlyArray<ThumbnailTiles>,
  toUrl: BitmapUrl,
  signal: AbortSignal,
): Promise<void> {
  let planned: PlannedThumbnail[]
  try {
    planned = await target.plan()
  } catch {
    if (signal.aborted) return
    useBrowserPictureStore
      .getState()
      .setEngineThumbnails(target.id, target.allFromServer())
    return
  }
  const client = renderEngine.client()
  if (signal.aborted || client === undefined) return
  const ask = serverAskOf(planned)
  const shown =
    useBrowserPictureStore.getState().engineThumbnails[target.id]?.thumbnails
  const thumbnails = await drawnOrKept(
    {
      pictureUrl: target.pictureUrl,
      planned,
      tiles,
      ...(shown === undefined ? {} : { shown }),
    },
    client,
    toUrl,
    signal,
  )
  if (thumbnails === undefined) return
  if (signal.aborted) {
    revokeUnshown(thumbnails, shown)
    return
  }
  useBrowserPictureStore
    .getState()
    .setEngineThumbnails(target.id, { ask, thumbnails })
}

/**
 * Keeps the small pictures of a document's steps drawn by the browser engine
 * while one draws its canvas (decisions 12 and 36 of the browser preview
 * to-do): the pipeline as the canvas shows it, edits not yet saved included,
 * is planned shortly after each change and every picture the engine can draw
 * is drawn, inside 96 px, a picture it shows already kept. The pictures after
 * a step with no browser version are left to the server, which is also asked
 * for the pictures as tiles the engine draws the steps after such a step on.
 * A picture that cannot be drawn keeps the one it shows. Nothing is drawn
 * while the server previews draw the canvas. While the canvas is open the
 * document is marked as one the engine draws the small pictures of, and when
 * it closes the pictures drawn for it are freed.
 */
export function useEngineThumbnails(
  documentId: string,
  drawing: boolean,
  toUrl: BitmapUrl = bitmapUrl,
): void {
  const session = usePipelineStore((state) =>
    documentSession(state, documentId),
  )
  const client = useQueryClient()
  const version = useInputsVersion()
  const pipeline = useMemo(
    () => (session === undefined ? undefined : shownPipeline(session)),
    [session],
  )
  const tiles = useStartTiles(documentId)
  const pictureUrl = useCallback<PictureAddress>(
    (key) => documentPictureUrl(documentId, key),
    [documentId],
  )
  useOpenThumbnails(documentId)

  // biome-ignore lint/correctness/useExhaustiveDependencies: a new version means what the pictures are planned from changed
  useEffect(() => {
    if (!drawing || pipeline === undefined) return
    const controller = new AbortController()
    const target: ThumbnailTarget = {
      id: documentId,
      pictureUrl,
      plan: () => planThumbnails(pipeline, planLookups(client, documentId)),
      allFromServer: () => serverThumbnails(pipeline),
    }
    const timer = setTimeout(() => {
      void drawThumbnailsFor(target, tiles, toUrl, controller.signal)
    }, THUMBNAIL_DELAY_MS)
    return () => {
      clearTimeout(timer)
      controller.abort()
    }
  }, [client, documentId, drawing, pipeline, pictureUrl, tiles, toUrl, version])
}

/** The server's pictures as tiles the engine may start the small pictures of a document or workflow on. */
export function useStartTiles(id: string): ThumbnailTiles[] {
  const kept = useServerThumbnails(id)?.tiles
  const canvas = useServerTiles(id)
  return useMemo(() => startTiles(kept, canvas), [kept, canvas])
}

/** Marks a document or workflow as one the engine draws the small pictures of while it is open, and frees the pictures drawn for it when it closes. */
export function useOpenThumbnails(id: string): void {
  useEffect(() => {
    useBrowserPictureStore.getState().openThumbnails(id)
    return () => {
      useBrowserPictureStore.getState().closeThumbnails(id)
    }
  }, [id])
}
