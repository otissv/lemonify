import { useCallback } from 'react'

import { ToolSwitch } from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

/** Whether the canvas shows the mask being edited alone, as its greys, or tinted over the picture (masks section 6); about the screen only, so nothing is saved. */
export function MaskViewOptions({
  documentId,
}: {
  documentId: string
}): React.JSX.Element {
  const alone = useUiStore((state) => state.maskAlone[documentId] ?? false)
  const setMaskAlone = useUiStore((state) => state.setMaskAlone)
  const handleCheckedChange = useCallback(
    (checked: boolean): void => {
      setMaskAlone(documentId, checked)
    },
    [documentId, setMaskAlone],
  )
  return (
    <ToolSwitch
      label="Show the mask alone"
      checked={alone}
      keyShortcuts={'Alt+\\'}
      onCheckedChange={handleCheckedChange}
    />
  )
}
