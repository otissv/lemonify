import { useCallback } from 'react'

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

interface MaskGreyProps {
  which: keyof MaskColours
  children: React.ReactNode
}

/** The grey a mask tool paints, as a slider with a hint of what it does (masks decision 10); the grey the other tool paints is not shown. */
export function MaskGrey({
  which,
  children,
}: MaskGreyProps): React.JSX.Element {
  return (
    <div className="flex flex-col gap-3">
      <ToolHint>{children}</ToolHint>
      <GreySlider which={which} label="Grey" />
    </div>
  )
}

/** What the brush paints on a mask. */
export function BrushGrey(): React.JSX.Element {
  return (
    <MaskGrey which="foreground">
      The brush paints the mask in this grey. Black hides, white shows and greys
      show partly.
    </MaskGrey>
  )
}

/** What the eraser paints on a mask. */
export function EraserGrey(): React.JSX.Element {
  return (
    <MaskGrey which="background">
      The eraser paints the mask in this grey. White shows, black hides and
      greys show partly.
    </MaskGrey>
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
