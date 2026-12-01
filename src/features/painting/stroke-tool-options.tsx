import { useId } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Slider } from '@/components/ui/slider'
import { Switch } from '@/components/ui/switch'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { useSelectedStep } from '@/features/layer-tools/use-selected-step'
import type { StrokeToolSettings } from '@/features/painting/brush-settings'
import { clearPainting } from '@/features/painting/painting-actions'
import { MAX_BRUSH_SPACING, MIN_BRUSH_SIZE } from '@/features/painting/stroke'
import { isImageLayer } from '@/features/pipeline/layer-kinds'

/** The largest size the slider offers; a tool itself goes larger from the command line. */
const SLIDER_MAX_SIZE = 500

type NumberSetting = 'size' | 'hardness' | 'opacity' | 'flow' | 'spacing'

/** Changes some of a stroke tool's settings, such as the store's setter for that tool. */
type ChangeSettings = (changes: Partial<StrokeToolSettings>) => void

interface ToolSliderProps {
  setting: NumberSetting
  label: string
  unit: string
  min: number
  max: number
  value: number
  onChange: ChangeSettings
}

/** One number setting of a stroke tool, as a labelled slider with its value. */
export function ToolSlider({
  setting,
  label,
  unit,
  min,
  max,
  value,
  onChange,
}: ToolSliderProps): React.JSX.Element {
  const id = useId()

  function handleValueChange(values: Array<number>): void {
    const next = values.at(0)
    if (next !== undefined) onChange({ [setting]: next })
  }

  return (
    <div className="flex flex-col gap-2">
      <div className="flex items-center justify-between">
        <Label id={id}>{label}</Label>
        <span className="text-body-md text-muted-foreground">
          {value}
          {unit}
        </span>
      </div>
      <Slider
        thumbLabel={label}
        aria-describedby={id}
        min={min}
        max={Math.max(max, value)}
        step={1}
        value={[value]}
        onValueChange={handleValueChange}
      />
    </div>
  )
}

interface PressureSwitchProps {
  checked: boolean
  onChange: ChangeSettings
}

/** Whether a pen pressing lightly draws a narrower line. */
export function PressureSwitch({
  checked,
  onChange,
}: PressureSwitchProps): React.JSX.Element {
  const id = useId()

  function handleCheckedChange(next: boolean): void {
    onChange({ pressure: next })
  }

  return (
    <div className="flex items-center justify-between gap-2">
      <Label htmlFor={id}>Pen pressure changes the size</Label>
      <Switch id={id} checked={checked} onCheckedChange={handleCheckedChange} />
    </div>
  )
}

interface StrokeShapeSettingsProps {
  settings: StrokeToolSettings
  onChange: ChangeSettings
}

/** A stroke tool's shape: size, hardness, opacity, flow, spacing and pen pressure. */
export function StrokeShapeSettings({
  settings,
  onChange,
}: StrokeShapeSettingsProps): React.JSX.Element {
  return (
    <>
      <ToolSlider
        setting="size"
        label="Size"
        unit=" px"
        min={MIN_BRUSH_SIZE}
        max={SLIDER_MAX_SIZE}
        value={settings.size}
        onChange={onChange}
      />
      <ToolSlider
        setting="hardness"
        label="Hardness"
        unit="%"
        min={0}
        max={100}
        value={settings.hardness}
        onChange={onChange}
      />
      <ToolSlider
        setting="opacity"
        label="Opacity"
        unit="%"
        min={1}
        max={100}
        value={settings.opacity}
        onChange={onChange}
      />
      <ToolSlider
        setting="flow"
        label="Flow"
        unit="%"
        min={1}
        max={100}
        value={settings.flow}
        onChange={onChange}
      />
      <ToolSlider
        setting="spacing"
        label="Spacing"
        unit="%"
        min={1}
        max={MAX_BRUSH_SPACING}
        value={settings.spacing}
        onChange={onChange}
      />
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
    step !== undefined && isImageLayer(step) && step.painting !== undefined

  function handleClick(): void {
    if (step !== undefined) clearPainting(documentId, step.id)
  }

  return (
    <Button variant="outline" disabled={!painted} onClick={handleClick}>
      Clear painting
    </Button>
  )
}
