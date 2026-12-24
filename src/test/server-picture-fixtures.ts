import type { QueryClient } from '@tanstack/react-query'

import { documentPreviewQuery } from '@/features/documents/document-picture-queries'
import type {
  DocumentPreview,
  DocumentThumbnails,
  ServerThumbnails,
  ThumbnailTiles,
} from '@/features/documents/document-render'
import {
  ServerPictureKind,
  serverPictureKey,
} from '@/features/documents/server-pictures'
import type { PictureTiles } from '@/features/documents/tile-queries'

const PREVIEW: DocumentPreview = {
  key: 'preview',
  size: { width: 40, height: 30 },
  pendingStepIds: [],
  waitingLayerIds: [],
  outOfDateDepthIds: [],
  problems: [],
}

/** Shows a preview as if the server had just made it. */
export function givePreview(
  client: QueryClient,
  documentId: string,
  preview: Partial<DocumentPreview> = {},
): void {
  client.setQueryData(documentPreviewQuery(documentId).queryKey, {
    ...PREVIEW,
    ...preview,
  })
}

/** Shows small pictures as if the server had just made them. */
export function giveThumbnails(
  client: QueryClient,
  id: string,
  thumbnails: DocumentThumbnails,
  tiles: ReadonlyArray<ThumbnailTiles> = [],
): void {
  client.setQueryData<ServerThumbnails>(
    serverPictureKey(ServerPictureKind.Thumbnails, id),
    { thumbnails, tiles },
  )
}

/** Gives the engine a picture to draw on as if the server had just made it. */
export function giveTiles(
  client: QueryClient,
  id: string,
  tiles: PictureTiles,
): void {
  client.setQueryData(serverPictureKey(ServerPictureKind.Tiles, id), tiles)
}
