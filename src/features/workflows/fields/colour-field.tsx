import { useCallback } from 'react'

import {
  ColourClear,
  ColourEyedropper,
  ColourRoot,
  ColourSwatch,
  ColourText,
} from '@/features/colour/colour-control'
import { ColourPicker } from '@/features/colour/colour-picker'
import { formatHex, parseColour } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'
import type { ControlProps } from '@/features/workflows/fields/control-props'

/** A tool's colour option: the colour control with every part, kept as hex (`#rrggbb`, or `#rrggbbaa` when see-through). A required colour cannot be cleared. */
export function ColourControl({
  field,
  value,
  problem,
  onChange,
  id,
  describedBy,
}: ControlProps): React.JSX.Element {
  const { name, label, required } = field

  const handleChange = useCallback(
    (colour: Rgba): void => {
      onChange(name, formatHex(colour))
    },
    [onChange, name],
  )

  const handleClear = useCallback((): void => {
    onChange(name, undefined)
  }, [onChange, name])

  return (
    <ColourRoot
      colour={parseColour(value)}
      onChange={handleChange}
      onClear={required ? undefined : handleClear}
    >
      <ColourSwatch label={label}>
        <ColourPicker />
      </ColourSwatch>
      <ColourText
        id={id}
        required={required}
        aria-invalid={problem ? true : undefined}
        aria-describedby={describedBy}
      />
      <ColourEyedropper />
      <ColourClear label={label} />
    </ColourRoot>
  )
}
