import { useCallback } from 'react'

import { useUploadImage } from '@/features/sources/use-upload-image'
import { useUploadStore } from '@/store/upload-store'

/** Queues files to upload to the library. */
export function useLibraryUploads(): (files: ReadonlyArray<File>) => void {
  const upload = useUploadImage()
  const add = useUploadStore((state) => state.add)
  return useCallback((files) => add(files, upload), [add, upload])
}
