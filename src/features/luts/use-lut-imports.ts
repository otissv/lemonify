import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import { importLutOptions } from '@/features/luts/luts-queries'
import { useLutImportStore } from '@/store/upload-store'

/** Queues LUT files to import into the library, each shown in the lists once it is there. */
export function useLutImports(): (files: ReadonlyArray<File>) => void {
  const { mutateAsync: importLut } = useMutation(
    importLutOptions(useQueryClient()),
  )
  const add = useLutImportStore((state) => state.add)
  return useCallback(
    (files) => {
      add(files, (file, onProgress) => importLut({ file, onProgress }))
    },
    [add, importLut],
  )
}
