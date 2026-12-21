import { useCallback } from 'react'

import { PaintColour } from '@/features/painting/brush-options'
import type { GradientSettings } from '@/features/painting/brush-settings'
import {
  GradientTypePicker,
  StopList,
} from '@/features/painting/gradient-options'
import {
  MAX_FILL_SHARE,
  isGradientLayer,
} from '@/features/pipeline/fill-layer-kinds'
import type {
  ColourFill,
  Fill,
  FillLayerStep,
  GradientFill,
} from '@/features/pipeline/fill-layer-kinds'
import { useStepDraft } from '@/features/pipeline/use-step-draft'
import { NumberField } from '@/features/tools/layer-settings-form'

type Share = GradientFill['from']

interface GradientEndProps {
  /** What the end is called: "Start" or "End". */
  label: string
  end: Share
  onChange: (end: Share) => void
}

/** Where one end of a gradient is, as shares of the canvas's width and height. */
function GradientEnd({
  label,
  end,
  onChange,
}: GradientEndProps): React.JSX.Element {
  const handleX = useCallback(
    (x: number): void => {
      onChange([x, end[1]])
    },
    [end, onChange],
  )
  const handleY = useCallback(
    (y: number): void => {
      onChange([end[0], y])
    },
    [end, onChange],
  )
  return (
    <fieldset aria-label={label} className="m-0 flex gap-3 border-0 p-0">
      <NumberField
        label={`${label} across (%)`}
        value={end[0]}
        min={-MAX_FILL_SHARE}
        max={MAX_FILL_SHARE}
        whole={false}
        onCommit={handleX}
      />
      <NumberField
        label={`${label} down (%)`}
        value={end[1]}
        min={-MAX_FILL_SHARE}
        max={MAX_FILL_SHARE}
        whole={false}
        onCommit={handleY}
      />
    </fieldset>
  )
}

function sameShare(first: Share, second: Share): boolean {
  return first[0] === second[0] && first[1] === second[1]
}

interface FillFieldsProps<F> {
  fill: F
  onChange: (fill: F) => void
}

/** A gradient layer's gradient: its type, where it starts and ends across the canvas, and its colour stops. */
export function GradientFillFields({
  fill,
  onChange,
}: FillFieldsProps<GradientFill>): React.JSX.Element {
  const handleSettings = useCallback(
    (changes: Partial<GradientSettings>): void => {
      onChange({
        ...fill,
        type: changes.type ?? fill.type,
        stops: changes.stops ?? fill.stops,
      })
    },
    [fill, onChange],
  )
  const handleFrom = useCallback(
    (from: Share): void => {
      if (!sameShare(from, fill.to)) onChange({ ...fill, from })
    },
    [fill, onChange],
  )
  const handleTo = useCallback(
    (to: Share): void => {
      if (!sameShare(fill.from, to)) onChange({ ...fill, to })
    },
    [fill, onChange],
  )
  return (
    <div className="flex flex-col gap-4">
      <GradientTypePicker value={fill.type} onChange={handleSettings} />
      <p className="text-caption text-muted-foreground">
        Where it starts and ends, as a share of the canvas: 0% is the left or
        top edge, 100% the right or bottom.
      </p>
      <GradientEnd label="Start" end={fill.from} onChange={handleFrom} />
      <GradientEnd label="End" end={fill.to} onChange={handleTo} />
      <StopList stops={fill.stops} onChange={handleSettings} />
    </div>
  )
}

/** A colour layer's colour; how much it covers is the layer's opacity. */
export function ColourFillFields({
  fill,
  onChange,
}: FillFieldsProps<ColourFill>): React.JSX.Element {
  const handleColour = useCallback(
    ({ colour }: { colour: string }): void => {
      onChange({ ...fill, colour })
    },
    [fill, onChange],
  )
  return (
    <PaintColour label="Colour" hex={fill.colour} onChange={handleColour} />
  )
}

interface FillLayerOptionsProps {
  step: FillLayerStep
  /** Saves the fill as one change. */
  onCommit: (fill: Fill) => void
}

/** What a fill layer draws, edited as a draft and saved as one change shortly after the last edit or when focus leaves the fields. */
export function FillLayerOptions({
  step,
  onCommit,
}: FillLayerOptionsProps): React.JSX.Element {
  const { draft, change, flush } = useStepDraft<Fill>(step.fill, onCommit)
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the fields, so this only saves the pending edit when focus leaves them
    <div className="flex flex-col gap-4" onBlur={flush}>
      {isGradientLayer(step) && 'stops' in draft ? (
        <GradientFillFields fill={draft} onChange={change} />
      ) : null}
      {!isGradientLayer(step) && 'colour' in draft ? (
        <ColourFillFields fill={draft} onChange={change} />
      ) : null}
    </div>
  )
}
