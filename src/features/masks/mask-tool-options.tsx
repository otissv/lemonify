import { RiArrowLeftRightLine } from '@remixicon/react'
import { useCallback } from 'react'

import { Button } from '@/components/ui/button'
import { MaskChoice } from '@/features/masks/mask-fields'
import type { MaskColours } from '@/features/masks/mask-tool-settings'
import { ToolHint, ToolSlider } from '@/features/painting/stroke-tool-options'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'
import { useUiStore } from '@/store/ui-store'

const HEX = 16
const HEX_DIGITS = 2

function toneOf(grey: string): number {
  return Number.parseInt(grey.slice(1, 1 + HEX_DIGITS), HEX)
}

function greyOf(tone: number): string {
  const pair = Math.round(tone).toString(HEX).padStart(HEX_DIGITS, '0')
  return `#${pair}${pair}${pair}`
}

interface GreySliderProps {
  which: keyof MaskColours
  label: string
}

/** One of the mask's greys as a slider from black (0) to white (255), with its swatch. */
function GreySlider({ which, label }: GreySliderProps): React.JSX.Element {
  const grey = useUiStore((state) => state.maskColours[which])
  const setMaskColours = useUiStore((state) => state.setMaskColours)
  const handleChange = useCallback(
    (changes: Partial<Record<'tone', number>>): void => {
      if (changes.tone !== undefined)
        setMaskColours({ [which]: greyOf(changes.tone) })
    },
    [which, setMaskColours],
  )
  return (
    <div className="flex items-end gap-3">
      <span
        aria-hidden="true"
        className="size-8 shrink-0 rounded-sm border border-border"
        style={{ backgroundColor: grey }}
      />
      <div className="min-w-0 flex-1">
        <ToolSlider
          setting="tone"
          label={label}
          unit=""
          min={0}
          max={BYTE_MAX}
          value={toneOf(grey)}
          onChange={handleChange}
        />
      </div>
    </div>
  )
}

/** The greys a mask is painted with (masks decision 10): the brush's and the eraser's, swapped with X and set back to black and white with D. */
export function MaskColourOptions(): React.JSX.Element {
  const swapMaskColours = useUiStore((state) => state.swapMaskColours)
  const resetMaskColours = useUiStore((state) => state.resetMaskColours)
  return (
    <div className="flex flex-col gap-3">
      <ToolHint>
        Black hides, white shows and greys show partly. The brush paints the
        foreground and the eraser the background.
      </ToolHint>
      <GreySlider which="foreground" label="Foreground" />
      <GreySlider which="background" label="Background" />
      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-keyshortcuts="X"
          onClick={swapMaskColours}
        >
          <RiArrowLeftRightLine aria-hidden="true" className="size-4" />
          Swap
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          aria-keyshortcuts="D"
          onClick={resetMaskColours}
        >
          Black and white
        </Button>
      </div>
    </div>
  )
}

const MODE_CHOICES: ReadonlyArray<{ value: SelectionMode; label: string }> = [
  { value: 'add', label: 'Add' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'intersect', label: 'Intersect' },
]

/** How a shape or gradient drawn on a mask joins its list, and how strongly (masks decision 18); each part's own are edited in the mask's options after. */
export function MaskPartSettings(): React.JSX.Element {
  const settings = useUiStore((state) => state.maskPart)
  const setMaskPart = useUiStore((state) => state.setMaskPart)
  const handleMode = useCallback(
    (mode: SelectionMode): void => {
      setMaskPart({ mode })
    },
    [setMaskPart],
  )
  return (
    <div className="flex flex-col gap-4">
      <MaskChoice
        label="Joins"
        value={settings.mode}
        choices={MODE_CHOICES}
        onChoose={handleMode}
      />
      <ToolSlider
        setting="strength"
        label="Strength"
        unit="%"
        min={0}
        max={PERCENT}
        value={settings.strength}
        onChange={setMaskPart}
      />
    </div>
  )
}
