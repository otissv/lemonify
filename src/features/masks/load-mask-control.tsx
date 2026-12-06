import { useCallback, useState } from 'react'

import { LoadMaskSelection } from '@/features/masks/load-mask-selection'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import { loadMaskAsSelection } from '@/features/painting/painting-actions'
import type { SelectionShapeMode } from '@/features/painting/selection'
import { useUiStore } from '@/store/ui-store'

interface LoadMaskControlProps {
  documentId: string
  stepId: string
  targets: ReadonlyArray<SelectionTarget>
}

/** Loads the step's mask as a pixel layer's selection (masks decision 16), saying why when it cannot. */
export function LoadMaskControl({
  documentId,
  stepId,
  targets,
}: LoadMaskControlProps): React.JSX.Element {
  const [notice, setNotice] = useState('')
  const handleLoad = useCallback(
    (layerId: string, mode: SelectionShapeMode): void => {
      const { strength } = useUiStore.getState().select
      void loadMaskAsSelection(
        documentId,
        stepId,
        layerId,
        mode,
        strength,
      ).then(setNotice)
    },
    [documentId, stepId],
  )
  return (
    <LoadMaskSelection layers={targets} notice={notice} onLoad={handleLoad} />
  )
}
