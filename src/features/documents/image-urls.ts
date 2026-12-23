import { API_PREFIX } from '@/features/api/api-address'
import { tileName } from '@/lib/images/tile-pyramid'
import type { TileAddress } from '@/lib/images/tile-pyramid'

/** Where the browser reads images the server holds. */

/** Where the server's picture with a render key is read as tiles: a document's or a workflow's. */
export type PictureAddress = (key: string) => string

export function sourceImageUrl(sourceId: string): string {
  return `${API_PREFIX}/images/${encodeURIComponent(sourceId)}/file`
}

/** An uploaded image as the browser engines draw from it, kept as tiles (decisions 4 and 27 of the browser preview to-do): its size is read at this address and its tiles under it. */
export function sourcePreviewCopyUrl(sourceId: string): string {
  return `${API_PREFIX}/preview-copies/images/${encodeURIComponent(sourceId)}`
}

/** A Portrait focus depth kept with one of the User's documents, by its digest, as a grey PNG (AI tools decision 40). */
export function portraitDepthUrl(digest: string): string {
  return `${API_PREFIX}/portrait-depths/${encodeURIComponent(digest)}`
}

/** An AI result, by its key, as the browser engines draw from it, kept as tiles. */
export function resultPreviewCopyUrl(key: string): string {
  return `${API_PREFIX}/preview-copies/ai-results/${encodeURIComponent(key)}`
}

/** A full-size picture of a document that a job made as tiles, which the browser engines draw the later steps on (decisions 5 and 27). */
export function documentPictureUrl(documentId: string, key: string): string {
  return `${API_PREFIX}/documents/${encodeURIComponent(documentId)}/pictures/${encodeURIComponent(key)}`
}

/** A full-size picture of a workflow diagram node that a job made as tiles, which the browser engines draw the nodes after it on (decision 37). */
export function workflowPictureUrl(workflowId: string, key: string): string {
  return `${API_PREFIX}/workflows/${encodeURIComponent(workflowId)}/pictures/${encodeURIComponent(key)}`
}

/** Where one tile of a picture kept as tiles is read. */
export function pictureTileUrl(picture: string, tile: TileAddress): string {
  return `${picture}/tiles/${tileName(tile)}`
}

export function previewImageUrl(documentId: string, key: string): string {
  return `${API_PREFIX}/documents/${encodeURIComponent(documentId)}/renders/preview/${encodeURIComponent(key)}`
}

/** An AI mask tool's matte while the person works, such as Click to select's (AI tools decision 13). */
export function maskPreviewUrl(documentId: string, key: string): string {
  return `${API_PREFIX}/documents/${encodeURIComponent(documentId)}/renders/mask-preview/${encodeURIComponent(key)}`
}

export function thumbnailImageUrl(documentId: string, key: string): string {
  return `${API_PREFIX}/documents/${encodeURIComponent(documentId)}/renders/thumbnail/${encodeURIComponent(key)}`
}

/** The large picture of a workflow diagram node, shown beside the diagram. */
export function workflowPreviewImageUrl(
  workflowId: string,
  key: string,
): string {
  return `${API_PREFIX}/workflows/${encodeURIComponent(workflowId)}/renders/preview/${encodeURIComponent(key)}`
}

export function workflowThumbnailImageUrl(
  workflowId: string,
  key: string,
): string {
  return `${API_PREFIX}/workflows/${encodeURIComponent(workflowId)}/renders/workflow-node/${encodeURIComponent(key)}`
}

export function resultDownloadUrl(resultId: string): string {
  return `${API_PREFIX}/results/${encodeURIComponent(resultId)}/file`
}

/** Every finished image of a workflow run, in one zip file. */
export function runArchiveUrl(runId: string): string {
  return `${API_PREFIX}/runs/${encodeURIComponent(runId)}/file`
}
