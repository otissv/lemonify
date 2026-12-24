import { queryOptions } from '@tanstack/react-query'
import { useMemo } from 'react'

import { PREVIEW_DELAY_MS } from '@/features/documents/document-picture-queries'
import type { ServerPicture } from '@/features/documents/document-render'
import {
  PICTURE_FAILED,
  ServerPictureKind,
  madeByJob,
  serverPictureKey,
  settled,
  useServerMade,
} from '@/features/documents/server-pictures'
import type { JobView } from '@/features/jobs/job-view'
import type { PictureSize } from '@/features/pipeline/canvas'
import {
  requestPictureTiles,
  requestWorkflowPictureTiles,
} from '@/features/render/renders-client'
import { JobKind } from '@/server/jobs/job-types'
import type { JobResult } from '@/server/jobs/job-types'

/** The server's picture through a step at full size, kept as tiles. */
export type PictureTiles = {
  throughStepId: string
  key: string
  size: PictureSize
}

/** How one kind of item asks for its picture as tiles: the job that makes it, and the picture its result names. */
interface PictureTilesAsk {
  queue: () => Promise<JobView>
  pictureOf: (
    result: JobResult | null,
  ) => { key: string; width: number; height: number } | undefined
}

function tilesQuery(
  id: string,
  throughStepId: string,
  { queue, pictureOf }: PictureTilesAsk,
) {
  return queryOptions({
    queryKey: serverPictureKey(ServerPictureKind.Tiles, id),
    queryFn: async ({ signal }): Promise<PictureTiles> => {
      await settled(PREVIEW_DELAY_MS, signal)
      const picture = pictureOf(await madeByJob(queue, signal))
      if (picture === undefined) throw new Error(PICTURE_FAILED)
      const { key, width, height } = picture
      return { throughStepId, key, size: { width, height } }
    },
  })
}

/** A document's picture through the last step the browser cannot draw, as the document is saved, which the engine draws the rest on (decisions 5 and 27 of the browser preview to-do). */
export function documentTilesQuery(documentId: string, throughStepId: string) {
  return tilesQuery(documentId, throughStepId, {
    queue: () => requestPictureTiles({ documentId, throughStepId }),
    pictureOf: (result) =>
      result?.kind === JobKind.Preview ? result : undefined,
  })
}

/** A workflow diagram node's picture through the last step the browser cannot draw, with `sourceId` (else the last input image added) in its input layer, as the workflow is saved (decision 37). */
export function workflowTilesQuery(
  workflowId: string,
  throughStepId: string,
  sourceId: string | undefined,
) {
  return tilesQuery(workflowId, throughStepId, {
    queue: () =>
      requestWorkflowPictureTiles(
        sourceId === undefined
          ? { workflowId, throughStepId }
          : { workflowId, throughStepId, sourceId },
      ),
    pictureOf: (result) =>
      result?.kind === JobKind.WorkflowPreview
        ? (result.picture ?? undefined)
        : undefined,
  })
}

export type TilesQuery = ReturnType<typeof tilesQuery>

/** The server's picture the engine draws a document or workflow on: the last one made, and whether the next is on its way. */
export function useServerTiles(id: string): ServerPicture {
  const { data, status, error } = useServerMade<PictureTiles>(
    ServerPictureKind.Tiles,
    id,
  )
  return useMemo(
    () => ({ ...data, status, ...(error === undefined ? {} : { error }) }),
    [data, status, error],
  )
}
