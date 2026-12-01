/** Where the browser reads images the server holds. */

export function sourceImageUrl(sourceId: string): string {
  return `/api/sources/${encodeURIComponent(sourceId)}`
}

/** An uploaded image as the browser engines render from it (decision 4 of the browser preview to-do). */
export function sourcePreviewCopyUrl(sourceId: string): string {
  return `/api/preview-copies/sources/${encodeURIComponent(sourceId)}`
}

/** An AI result, by its key, as the browser engines render from it. */
export function resultPreviewCopyUrl(key: string): string {
  return `/api/preview-copies/results/${encodeURIComponent(key)}`
}

export function previewImageUrl(documentId: string, key: string): string {
  return `/api/documents/${encodeURIComponent(documentId)}/renders/preview/${encodeURIComponent(key)}`
}

export function thumbnailImageUrl(documentId: string, key: string): string {
  return `/api/documents/${encodeURIComponent(documentId)}/renders/thumbnail/${encodeURIComponent(key)}`
}

/** The large picture of a workflow diagram node, shown beside the diagram. */
export function workflowPreviewImageUrl(
  workflowId: string,
  key: string,
): string {
  return `/api/workflows/${encodeURIComponent(workflowId)}/renders/preview/${encodeURIComponent(key)}`
}

export function workflowThumbnailImageUrl(
  workflowId: string,
  key: string,
): string {
  return `/api/workflows/${encodeURIComponent(workflowId)}/renders/workflow-node/${encodeURIComponent(key)}`
}

export function resultDownloadUrl(resultId: string): string {
  return `/api/results/${encodeURIComponent(resultId)}`
}

/** Every finished image of a workflow run, in one zip file. */
export function runArchiveUrl(runId: string): string {
  return `/api/workflow-runs/${encodeURIComponent(runId)}/archive`
}
