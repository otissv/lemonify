import { useCallback, useState } from 'react'

import { transferMask } from '@/features/masks/mask-actions'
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
  const [notice, setNotice] = useState('')
  const handleTransfer = useCallback(
    (toId: string, move: boolean): void => {
      void transferMask(documentId, stepId, toId, move).then(setNotice)
    },
    [documentId, stepId],
  )
  return (
    <MaskTransferMenu
      steps={steps}
      notice={notice}
      onTransfer={handleTransfer}
    />
  )
}
