import { useEffect, useState } from 'react'

import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'

interface StrengthFieldProps {
  value: number
  min: number
  max: number
  /** Called once a slider move is let go or a typed value is committed, so a drag is one change. */
  onCommit: (strength: number) => void
}

/** The Strength field of an AI step's settings, in per cent. */
export function StrengthField({
  value,
  min,
  max,
  onCommit,
}: StrengthFieldProps): React.JSX.Element {
  const [strength, setStrength] = useState(value)

  useEffect(() => {
    setStrength(value)
  }, [value])

  return (
    <NumberSlider
      label="Strength"
      value={strength}
      min={min}
      max={max}
      onValueChange={setStrength}
      onValueCommit={onCommit}
    >
      <NumberSliderHeader>
        <NumberSliderLabel />
        <NumberSliderInput unit="%" />
      </NumberSliderHeader>
      <NumberSliderTrack />
    </NumberSlider>
  )
}
