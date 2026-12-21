import { useCallback, useId } from 'react'

import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import type { LayerToolOptionsProps } from '@/features/layer-tools/layer-tool'
import { SELECTION_SHAPE_MODES } from '@/features/painting/selection'
import type { SelectionShapeMode } from '@/features/painting/selection'
import { MAX_BUCKET_TOLERANCE } from '@/features/painting/stroke'
import {
  ToolHint,
  ToolSlider,
  ToolSwitch,
} from '@/features/painting/stroke-tool-options'
import { PERCENT } from '@/lib/numbers'
import { useUiStore } from '@/store/ui-store'

const MODE_LABELS: Readonly<Record<SelectionShapeMode, string>> = {
  new: 'New',
  add: 'Add',
  subtract: 'Subtract',
  intersect: 'Intersect',
}

const MODIFIERS_HINT =
  'Hold Shift to add, Alt to subtract, or both to intersect.'

function isMode(value: string): value is SelectionShapeMode {
  return SELECTION_SHAPE_MODES.some((mode) => mode === value)
}

function ModeChoice({ mode }: { mode: SelectionShapeMode }): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem id={id} value={mode} />
      <Label htmlFor={id}>{MODE_LABELS[mode]}</Label>
    </div>
  )
}

/** How a new shape joins what is selected (decision 38 of the painting to-do), shared by every selection tool. */
function SelectModePicker(): React.JSX.Element {
  const id = useId()
  const mode = useUiStore((state) => state.select.mode)
  const setSelect = useUiStore((state) => state.setSelect)
  const handleValueChange = useCallback(
    (next: string): void => {
      if (isMode(next)) setSelect({ mode: next })
    },
    [setSelect],
  )
  return (
    <div className="flex flex-col gap-2">
      <Label id={id}>Selection</Label>
      <RadioGroup
        aria-labelledby={id}
        value={mode}
        onValueChange={handleValueChange}
        className="grid grid-cols-2 gap-2"
      >
        {SELECTION_SHAPE_MODES.map((choice) => (
          <ModeChoice key={choice} mode={choice} />
        ))}
      </RadioGroup>
    </div>
  )
}

/** How strongly a new shape joins what is selected (masks decision 19): below 100% it selects only partly. */
function SelectStrengthSlider(): React.JSX.Element {
  const strength = useUiStore((state) => state.select.strength)
  const setSelect = useUiStore((state) => state.setSelect)
  return (
    <ToolSlider
      setting="strength"
      label="Strength"
      unit="%"
      min={0}
      max={PERCENT}
      value={strength}
      onChange={setSelect}
    />
  )
}

/** A selection tool's options: what it does, and how its shape joins what is selected. */
function SelectToolOptions({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className="flex flex-col gap-4">
      <ToolHint>
        {children} {MODIFIERS_HINT}
      </ToolHint>
      <SelectModePicker />
      <SelectStrengthSlider />
    </div>
  )
}

export function RectangleSelectOptions(
  _props: LayerToolOptionsProps,
): React.JSX.Element {
  return (
    <SelectToolOptions>
      Drag to select a rectangle; click to select nothing.
    </SelectToolOptions>
  )
}

export function EllipseSelectOptions(
  _props: LayerToolOptionsProps,
): React.JSX.Element {
  return (
    <SelectToolOptions>
      Drag to select an ellipse; click to select nothing.
    </SelectToolOptions>
  )
}

export function LassoOptions(_props: LayerToolOptionsProps): React.JSX.Element {
  return <SelectToolOptions>Drag around the part to select.</SelectToolOptions>
}

export function PolygonLassoOptions(
  _props: LayerToolOptionsProps,
): React.JSX.Element {
  return (
    <SelectToolOptions>
      Click each corner; double-click or press Enter to close. Backspace takes
      the last corner back, Escape drops them all.
    </SelectToolOptions>
  )
}

/** The magic wand's options: how it picks pixels, as the paint bucket does, and how its area joins what is selected. */
export function WandOptions(_props: LayerToolOptionsProps): React.JSX.Element {
  const settings = useUiStore((state) => state.select)
  const setSelect = useUiStore((state) => state.setSelect)
  const handleContiguous = useCallback(
    (contiguous: boolean): void => {
      setSelect({ contiguous })
    },
    [setSelect],
  )
  return (
    <div className="flex flex-col gap-4">
      <SelectToolOptions>
        Click to select the area of similar colour around the point, found from
        the layer's own pixels.
      </SelectToolOptions>
      <ToolSlider
        setting="tolerance"
        label="Tolerance"
        unit=""
        min={0}
        max={MAX_BUCKET_TOLERANCE}
        value={settings.tolerance}
        onChange={setSelect}
      />
      <ToolSwitch
        label="Contiguous"
        checked={settings.contiguous}
        onCheckedChange={handleContiguous}
      />
    </div>
  )
}
