import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import { usePreview } from '@/features/pipeline/use-preview'
import type { PipelinePreview } from '@/features/pipeline/use-preview'
import { useUiStore } from '@/store/ui-store'

export interface ShownPicture {
  picture: PictureSource
  name: string
}

/** The picture a person is shown, which is the original while they compare. */
export function shownPictureSource(
  preview: Pick<PipelinePreview, 'picture' | 'originalUrl'>,
  showOriginal: boolean,
): PictureSource | undefined {
  if (!showOriginal) return preview.picture
  return preview.originalUrl === undefined
    ? undefined
    : { kind: PictureSourceKind.Url, url: preview.originalUrl }
}

/** The picture the canvas shows for a document, for anything else that shows it too. Undefined while the document loads or has no picture yet. */
export function useShownPicture(documentId: string): ShownPicture | undefined {
  const showOriginal = useUiStore(
    (state) => state.showOriginal[documentId] ?? false,
  )
  const preview = usePreview(documentId)
  if (!preview) return undefined
  const picture = shownPictureSource(preview, showOriginal)
  if (picture === undefined) return undefined
  return { picture, name: preview.document.name }
}
