import { useCallback, useState } from 'react'

import { transparencyMask } from '@/features/masks/transparency-mask-functions'
import { setOwnMask } from '@/features/pipeline/pipeline-actions'
import { errorMessage } from '@/lib/error-message'

const FAILED = 'The mask could not be made from the transparency.'

export interface TransparencyMaskRun {
  /** Gives the layer the mask of its transparency; answers whether it did. */
  run: () => Promise<boolean>
  /** Why the last run failed, or '' when it did not. */
  problem: string
}

export function useTransparencyMask(
  documentId: string,
  layerId: string,
): TransparencyMaskRun {
  const [problem, setProblem] = useState('')
  const run = useCallback(async (): Promise<boolean> => {
    setProblem('')
    try {
      const mask = await transparencyMask({ data: { documentId, layerId } })
      setOwnMask(documentId, layerId, mask)
      return true
    } catch (error) {
      setProblem(errorMessage(error, FAILED))
      return false
    }
  }, [documentId, layerId])
  return { run, problem }
}
