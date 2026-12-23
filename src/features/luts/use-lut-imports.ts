import { useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import type { SendFile } from '@/features/api/send-file'
import type { LutSummary } from '@/features/luts/lut.schema'
import { lutAdded } from '@/features/luts/luts-queries'
import { uploadLut } from '@/features/luts/upload-lut'
import { useLutImportStore } from '@/store/upload-store'

/** Queues LUT files to import into the library, each shown in the lists once it is there. */
export function useLutImports(): (files: ReadonlyArray<File>) => void {
  const client = useQueryClient()
  const add = useLutImportStore((state) => state.add)
  return useCallback(
    (files) => {
      const importLut: SendFile<LutSummary> = async (file, onProgress) => {
        const lut = await uploadLut(file, onProgress)
        lutAdded(client, lut)
        return lut
      }
      add(files, importLut)
    },
    [add, client],
  )
}
