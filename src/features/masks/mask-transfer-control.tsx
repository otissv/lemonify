import { useCallback } from 'react'

import { transferMask } from '@/features/masks/mask-actions'
import { useMaskNotice } from '@/features/masks/mask-action-bar'
import { MaskTransferMenu } from '@/features/masks/mask-transfer-menu'
import type { MaskDestination } from '@/features/masks/mask-transfer-menu'

interface MaskTransferControlProps {
  documentId: string
  stepId: string
  steps: ReadonlyArray<MaskDestination>
}

/** Moves or copies the step's mask to another step (masks decision 17), saying why when it cannot. */
export function MaskTransferControl({
  documentId,
  stepId,
  steps,
}: MaskTransferControlProps): React.JSX.Element {
  const report = useMaskNotice()
  const handleTransfer = useCallback(
    (toId: string, move: boolean): void => {
      void transferMask(documentId, stepId, toId, move).then(report)
    },
    [documentId, stepId, report],
  )
  return <MaskTransferMenu steps={steps} onTransfer={handleTransfer} />
}
