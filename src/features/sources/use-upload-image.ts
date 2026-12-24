import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import type { SendFile } from '@/features/api/send-file'
import type { SourceSummary } from '@/features/documents/document'
import { uploadImageOptions } from '@/features/sources/images-queries'

export type UploadImage = SendFile<SourceSummary>

/** Uploads an image to the library, telling `onProgress` how much has gone, and shows it in every list of images. */
export function useUploadImage(): UploadImage {
  const { mutateAsync: upload } = useMutation(
    uploadImageOptions(useQueryClient()),
  )
  return useCallback(
    (file, onProgress) => upload({ file, onProgress }),
    [upload],
  )
}
