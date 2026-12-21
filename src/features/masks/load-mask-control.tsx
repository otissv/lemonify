import { useCallback } from 'react'

import { LoadMaskSelection } from '@/features/masks/load-mask-selection'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import { useMaskNotice } from '@/features/masks/mask-action-bar'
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
  const report = useMaskNotice()
  const handleLoad = useCallback(
    (layerId: string, mode: SelectionShapeMode): void => {
      const { strength } = useUiStore.getState().select
      void loadMaskAsSelection(
        documentId,
        stepId,
        layerId,
        mode,
        strength,
      ).then(report)
    },
    [documentId, stepId, report],
  )
  return <LoadMaskSelection layers={targets} onLoad={handleLoad} />
}
