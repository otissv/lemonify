import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import type { SendFile } from '@/features/api/send-file'
import type { SourceSummary } from '@/features/documents/document'
import { uploadSource } from '@/features/documents/upload-source'
import { imageUploaded } from '@/features/sources/images-queries'

export type UploadImage = SendFile<SourceSummary>

/** Uploads an image to the library, telling `onProgress` how much has gone, and shows it in every list of images. */
export function useUploadImage(): UploadImage {
  const client = useQueryClient()
  return useCallback(
    async (file, onProgress) => {
      const image = await uploadSource(file, onProgress)
      imageUploaded(client, image)
      return image
    },
    [client],
  )
}
