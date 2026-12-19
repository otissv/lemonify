import { useId } from 'react'

import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'
import {
  LAYER_BLENDS,
  MAX_LAYER_OPACITY,
  MIN_LAYER_OPACITY,
} from '@/features/pipeline/layer'
import type { LayerBlend } from '@/features/pipeline/layer'

export const BLEND_LABELS: Readonly<Record<LayerBlend, string>> = {
  normal: 'Normal',
  multiply: 'Multiply',
  screen: 'Screen',
  overlay: 'Overlay',
  darken: 'Darken',
  lighten: 'Lighten',
  'colour-dodge': 'Colour dodge',
  'colour-burn': 'Colour burn',
  'hard-light': 'Hard light',
  'soft-light': 'Soft light',
  difference: 'Difference',
  exclusion: 'Exclusion',
}

interface OptionSelectProps<T extends string> {
  label: string
  value: T
  labels: Readonly<Record<T, string>>
  options: ReadonlyArray<T>
  onChange: (value: T) => void
}

/** A labelled list of choices, for settings that take one of a few named values. */
export function OptionSelect<T extends string>({
  label,
  value,
  labels,
  options,
  onChange,
}: OptionSelectProps<T>): React.JSX.Element {
  const id = useId()

  function handleValueChange(next: string): void {
    const chosen = options.find((option) => option === next)
    if (chosen !== undefined) onChange(chosen)
  }

  return (
    <div className="flex flex-col gap-2">
      <Label id={id}>{label}</Label>
      <Select value={value} onValueChange={handleValueChange}>
        <SelectTrigger aria-labelledby={id} className="w-full">
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option} value={option}>
              {labels[option]}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  )
}

interface BlendModeSelectProps {
  value: LayerBlend
  onChange: (mode: LayerBlend) => void
}

/** The blend modes, for a layer and for a step alike. */
export function BlendModeSelect({
  value,
  onChange,
}: BlendModeSelectProps): React.JSX.Element {
  return (
    <OptionSelect
      label="Blend mode"
      value={value}
      labels={BLEND_LABELS}
      options={LAYER_BLENDS}
      onChange={onChange}
    />
  )
}

interface OpacitySliderProps {
  /** What the share is called; "Opacity" unless the step calls it something else. */
  label?: string
  value: number
  onChange: (opacity: number) => void
}

/** Opacity as a percentage, 0 to 100. */
export function OpacitySlider({
  label = 'Opacity',
  value,
  onChange,
}: OpacitySliderProps): React.JSX.Element {
  return (
    <NumberSlider
      label={label}
      value={value}
      min={MIN_LAYER_OPACITY}
      max={MAX_LAYER_OPACITY}
      onValueChange={onChange}
    >
      <NumberSliderHeader>
        <NumberSliderLabel />
        <NumberSliderInput unit="%" />
      </NumberSliderHeader>
      <NumberSliderTrack />
    </NumberSlider>
  )
}
