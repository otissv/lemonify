import { RiAddLine, RiDeleteBinLine } from '@remixicon/react'
import { useCallback, useId } from 'react'

import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { MaskPartSettings } from '@/features/masks/mask-tool-options'
import { PaintColour } from '@/features/painting/brush-options'
import type { GradientSettings } from '@/features/painting/brush-settings'
import {
  canAddStop,
  canRemoveStop,
  withStopAdded,
  withStopChanged,
  withStopRemoved,
} from '@/features/painting/gradient-stops'
import type { GradientStop } from '@/features/painting/gradient-stops'
import { GRADIENT_TYPES } from '@/features/painting/stroke'
import type { GradientType } from '@/features/painting/stroke'
import {
  ClearPainting,
  ToolHint,
  ToolSlider,
} from '@/features/painting/stroke-tool-options'
import { useUiStore } from '@/store/ui-store'

const PERCENT = 100

const TYPE_LABELS: Readonly<Record<GradientType, string>> = {
  linear: 'Linear',
  radial: 'Radial',
}

function isGradientType(value: string): value is GradientType {
  return GRADIENT_TYPES.some((type) => type === value)
}

interface GradientTypePickerProps {
  value: GradientType
  onChange: (changes: Partial<GradientSettings>) => void
}

/** Whether the gradient runs along its line or outwards from its start. */
export function GradientTypePicker({
  value,
  onChange,
}: GradientTypePickerProps): React.JSX.Element {
  const id = useId()
  const handleValueChange = useCallback(
    (next: string): void => {
      if (isGradientType(next)) onChange({ type: next })
    },
    [onChange],
  )
  return (
    <div className="flex flex-col gap-2">
      <Label id={id}>Type</Label>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={handleValueChange}
        className="flex gap-4"
      >
        {GRADIENT_TYPES.map((type) => (
          <GradientTypeChoice key={type} type={type} />
        ))}
      </RadioGroup>
    </div>
  )
}

function GradientTypeChoice({
  type,
}: {
  type: GradientType
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem id={id} value={type} />
      <Label htmlFor={id}>{TYPE_LABELS[type]}</Label>
    </div>
  )
}

interface StopEditorProps {
  stop: GradientStop
  index: number
  removable: boolean
  onChange: (index: number, changes: Partial<GradientStop>) => void
  onRemove: (index: number) => void
}

/** One colour stop: its colour and where along the gradient it is. */
function StopEditor({
  stop,
  index,
  removable,
  onChange,
  onRemove,
}: StopEditorProps): React.JSX.Element {
  const name = `Stop ${index + 1}`
  const handleChange = useCallback(
    (changes: Partial<GradientStop>): void => {
      onChange(index, changes)
    },
    [index, onChange],
  )
  const handleRemove = useCallback((): void => {
    onRemove(index)
  }, [index, onRemove])
  return (
    <fieldset
      aria-label={name}
      className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0"
    >
      <div className="flex items-center justify-between">
        <span className="text-body-md font-medium">{name}</span>
        {removable ? (
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Remove stop ${index + 1}`}
            onClick={handleRemove}
          >
            <RiDeleteBinLine aria-hidden="true" />
          </Button>
        ) : null}
      </div>
      <PaintColour label="Colour" hex={stop.colour} onChange={handleChange} />
      <ToolSlider
        setting="at"
        label="Position"
        unit="%"
        min={0}
        max={PERCENT}
        value={stop.at}
        onChange={handleChange}
      />
    </fieldset>
  )
}

interface StopListProps {
  stops: ReadonlyArray<GradientStop>
  onChange: (changes: Partial<GradientSettings>) => void
}

/** The gradient's colour stops in order, each editable, with adding and taking away stops. */
export function StopList({
  stops,
  onChange,
}: StopListProps): React.JSX.Element {
  const handleStopChange = useCallback(
    (index: number, changes: Partial<GradientStop>): void => {
      onChange({ stops: withStopChanged(stops, index, changes) })
    },
    [onChange, stops],
  )
  const handleRemove = useCallback(
    (index: number): void => {
      onChange({ stops: withStopRemoved(stops, index) })
    },
    [onChange, stops],
  )
  const handleAdd = useCallback((): void => {
    onChange({ stops: withStopAdded(stops) })
  }, [onChange, stops])
  const removable = canRemoveStop(stops)
  return (
    <div className="flex flex-col gap-4">
      {stops.map((stop, index) => (
        <StopEditor
          // biome-ignore lint/suspicious/noArrayIndexKey: a stop is its place in the list; stops have no identity of their own
          key={index}
          stop={stop}
          index={index}
          removable={removable}
          onChange={handleStopChange}
          onRemove={handleRemove}
        />
      ))}
      <Button
        variant="outline"
        disabled={!canAddStop(stops)}
        onClick={handleAdd}
      >
        <RiAddLine aria-hidden="true" />
        Add a colour stop
      </Button>
    </div>
  )
}

/** The gradient tool's settings in the Tool options tab (decision 34 of the painting to-do): its type, colour stops and opacity, and clearing the layer's painting. */
export function GradientOptions({
  documentId,
  target,
}: LayerToolOptionsProps): React.JSX.Element {
  const settings = useUiStore((state) => state.gradient)
  const setGradient = useUiStore((state) => state.setGradient)
  if (target?.kind === 'mask')
    return (
      <div className="flex flex-col gap-4">
        <ToolHint>
          Drag from where the mask shows fully to where it ends, or press Space
          at each end of the point the arrow keys move, to add a gradient to the
          mask's list.
        </ToolHint>
        <GradientTypePicker value={settings.type} onChange={setGradient} />
        <MaskPartSettings />
      </div>
    )
  return (
    <div className="flex flex-col gap-4">
      <ToolHint>Drag from where the gradient starts to where it ends.</ToolHint>
      <GradientTypePicker value={settings.type} onChange={setGradient} />
      <StopList stops={settings.stops} onChange={setGradient} />
      <ToolSlider
        setting="opacity"
        label="Opacity"
        unit="%"
        min={1}
        max={PERCENT}
        value={settings.opacity}
        onChange={setGradient}
      />
      <ClearPainting documentId={documentId} />
    </div>
  )
}
