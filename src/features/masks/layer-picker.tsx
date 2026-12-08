import { useCallback, useId } from 'react'

import { Label } from '@/components/ui/label'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'

interface LayerPickerProps {
  label: string
  layers: ReadonlyArray<SelectionTarget>
  value: string
  onPick: (id: string) => void
}

/** Picks the pixel layer a mask part is made from. */
export function LayerPicker({
  label,
  layers,
  value,
  onPick,
}: LayerPickerProps): React.JSX.Element {
  const id = useId()
  const handleChange = useCallback(
    (event: React.ChangeEvent<HTMLSelectElement>): void => {
      onPick(event.target.value)
    },
    [onPick],
  )
  return (
    <div className="flex flex-col gap-1">
      <Label htmlFor={id}>{label}</Label>
      <select
        id={id}
        value={value}
        onChange={handleChange}
        className="h-9 rounded-md border border-border bg-transparent px-2 text-body-sm"
      >
        {layers.map((layer) => (
          <option key={layer.id} value={layer.id}>
            {layer.name}
          </option>
        ))}
      </select>
    </div>
  )
}
