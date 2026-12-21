import { useCallback, useId } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
} from '@/components/ui/number-slider'
import { Switch } from '@/components/ui/switch'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { useSelectedStep } from '@/features/layer-tools/use-selected-step'
import type { StrokeToolSettings } from '@/features/painting/brush-settings'
import { clearPainting } from '@/features/painting/painting-actions'
import {
  MAX_BRUSH_SIZE,
  MAX_BRUSH_SPACING,
  MIN_BRUSH_SIZE,
} from '@/features/painting/stroke'
import type { Brush } from '@/features/painting/stroke'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { PERCENT } from '@/lib/numbers'

/** The largest size the slider offers; a tool itself goes larger from the command line. */
const SLIDER_MAX_SIZE = 500

/** Changes some of a stroke tool's settings, such as the store's setter for that tool. */
type ChangeSettings = (changes: Partial<StrokeToolSettings>) => void

/** Changes one number setting of a stroke tool; any tool's setter that has it will do. */
type ChangeNumber<Setting extends string> = (
  changes: Partial<Record<Setting, number>>,
) => void

interface ToolSliderProps<Setting extends string> {
  setting: Setting
  label: string
  unit: string
  min: number
  max: number
  /** How high a typed value may go when it is above what the slider reaches. */
  typedMax?: number
  value: number
  onChange: ChangeNumber<Setting>
}

/** One number setting of a stroke tool, as a labelled slider with a box for its value. */
export function ToolSlider<Setting extends string>({
  setting,
  label,
  unit,
  min,
  max,
  typedMax,
  value,
  onChange,
}: ToolSliderProps<Setting>): React.JSX.Element {
  function handleValueChange(next: number): void {
    const changes: Partial<Record<Setting, number>> = {}
    changes[setting] = next
    onChange(changes)
  }

  return (
    <NumberSlider
      label={label}
      value={value}
      min={min}
      max={max}
      onValueChange={handleValueChange}
    >
      <NumberSliderHeader>
        <NumberSliderLabel />
        <NumberSliderInput unit={unit} max={typedMax} />
      </NumberSliderHeader>
      <NumberSliderTrack />
    </NumberSlider>
  )
}

interface NumberSettingProps<Setting extends string> {
  value: number
  onChange: ChangeNumber<Setting>
}

/** The diameter of a stroke tool at full pressure. */
export function SizeSlider({
  value,
  onChange,
}: NumberSettingProps<'size'>): React.JSX.Element {
  return (
    <ToolSlider
      setting="size"
      label="Size"
      unit="px"
      min={MIN_BRUSH_SIZE}
      max={SLIDER_MAX_SIZE}
      typedMax={MAX_BRUSH_SIZE}
      value={value}
      onChange={onChange}
    />
  )
}

/** How sharp the edge of a stroke tool is. */
export function HardnessSlider({
  value,
  onChange,
}: NumberSettingProps<'hardness'>): React.JSX.Element {
  return (
    <ToolSlider
      setting="hardness"
      label="Hardness"
      unit="%"
      min={0}
      max={PERCENT}
      value={value}
      onChange={onChange}
    />
  )
}

/** The gap between a stroke tool's dabs, as a share of its size. */
export function SpacingSlider({
  value,
  onChange,
}: NumberSettingProps<'spacing'>): React.JSX.Element {
  return (
    <ToolSlider
      setting="spacing"
      label="Spacing"
      unit="%"
      min={1}
      max={MAX_BRUSH_SPACING}
      value={value}
      onChange={onChange}
    />
  )
}

interface PressureSwitchProps {
  checked: boolean
  onChange: (changes: Pick<StrokeToolSettings, 'pressure'>) => void
}

interface ToolSwitchProps {
  label: string
  checked: boolean
  disabled?: boolean
  /** The keys that do the same, as `aria-keyshortcuts` names them. */
  keyShortcuts?: string
  onCheckedChange: (checked: boolean) => void
}

/** A tool setting that is on or off, with its label. */
export function ToolSwitch({
  label,
  checked,
  disabled = false,
  keyShortcuts,
  onCheckedChange,
}: ToolSwitchProps): React.JSX.Element {
  const id = useId()

  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>{label}</Label>
      <Switch
        id={id}
        checked={checked}
        disabled={disabled}
        aria-keyshortcuts={keyShortcuts}
        onCheckedChange={onCheckedChange}
      />
    </div>
  )
}

/** Whether a pen pressing lightly draws a narrower line. */
export function PressureSwitch({
  checked,
  onChange,
}: PressureSwitchProps): React.JSX.Element {
  const handleCheckedChange = useCallback(
    (next: boolean): void => {
      onChange({ pressure: next })
    },
    [onChange],
  )

  return (
    <ToolSwitch
      label="Pen pressure changes the size"
      checked={checked}
      onCheckedChange={handleCheckedChange}
    />
  )
}

interface BrushSlidersProps {
  settings: Brush
  onChange: (changes: Partial<Brush>) => void
}

/** A brush's shape: size, hardness, opacity, flow and spacing. */
export function BrushSliders({
  settings,
  onChange,
}: BrushSlidersProps): React.JSX.Element {
  return (
    <>
      <SizeSlider value={settings.size} onChange={onChange} />
      <HardnessSlider value={settings.hardness} onChange={onChange} />
      <ToolSlider
        setting="opacity"
        label="Opacity"
        unit="%"
        min={1}
        max={PERCENT}
        value={settings.opacity}
        onChange={onChange}
      />
      <ToolSlider
        setting="flow"
        label="Flow"
        unit="%"
        min={1}
        max={PERCENT}
        value={settings.flow}
        onChange={onChange}
      />
      <SpacingSlider value={settings.spacing} onChange={onChange} />
    </>
  )
}

interface StrokeShapeSettingsProps {
  settings: StrokeToolSettings
  onChange: ChangeSettings
}

/** A stroke tool's shape: its brush and pen pressure. */
export function StrokeShapeSettings({
  settings,
  onChange,
}: StrokeShapeSettingsProps): React.JSX.Element {
  return (
    <>
      <BrushSliders settings={settings} onChange={onChange} />
      <PressureSwitch checked={settings.pressure} onChange={onChange} />
    </>
  )
}

/** A line saying what a tool does. */
export function ToolHint({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return <p className="text-caption text-muted-foreground">{children}</p>
}

/** Takes the selected layer's painting away; offered only when it has one. */
export function ClearPainting({
  documentId,
}: LayerToolOptionsProps): React.JSX.Element {
  const step = useSelectedStep(documentId)
  const painted =
    step !== undefined && isPixelLayer(step) && step.painting !== undefined

  function handleClick(): void {
    if (step !== undefined) clearPainting(documentId, step.id)
  }

  return (
    <Button variant="outline" disabled={!painted} onClick={handleClick}>
      Clear painting
    </Button>
  )
}
