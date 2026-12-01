import { createContext, use, useEffect, useMemo, useState } from 'react'

import {
  OpenedColourContext,
  useColourControl,
} from '@/features/colour/colour-context'
import { HexField, NumberField } from '@/features/colour/colour-inputs'
import type { Rgba } from '@/features/colour/colour-value'
import { HUE_MAX, hsvToRgb, rgbToHsv } from '@/features/colour/colour-model'
import type { Hsv } from '@/features/colour/colour-model'
import { SaturationArea } from '@/features/colour/saturation-area'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'
import { checkerboard, colourOverChecker } from '@/features/colour/colour-style'

const CHECKER_SQUARE = 12
const RANGE_CLASSES =
  'h-3 w-full cursor-pointer appearance-none rounded-full border border-border [&::-moz-range-thumb]:size-4 [&::-moz-range-thumb]:rounded-full [&::-moz-range-thumb]:border-2 [&::-moz-range-thumb]:border-white [&::-webkit-slider-thumb]:size-4 [&::-webkit-slider-thumb]:appearance-none [&::-webkit-slider-thumb]:rounded-full [&::-webkit-slider-thumb]:border-2 [&::-webkit-slider-thumb]:border-white [&::-webkit-slider-thumb]:bg-transparent [&::-webkit-slider-thumb]:shadow-[0_0_0_1px_rgba(0,0,0,0.6)] focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none'

type Channel = 'r' | 'g' | 'b'

const CHANNEL_LABELS: Readonly<Record<Channel, string>> = {
  r: 'Red',
  g: 'Green',
  b: 'Blue',
}

/** The picker as its parts share it: the colour, the one it was opened on, its hue, saturation and brightness, and how to change them. */
interface ColourPickerState {
  colour: Rgba
  original: Rgba | undefined
  hsv: Hsv
  onChange: (colour: Rgba) => void
  /** Sets the hue, saturation and brightness, keeping the opacity unless given. */
  setHsv: (next: Hsv, alpha?: number) => void
  setChannel: (channel: Channel, value: number) => void
}

const ColourPickerContext = createContext<ColourPickerState | undefined>(
  undefined,
)

function usePicker(): ColourPickerState {
  const state = use(ColourPickerContext)
  if (state === undefined)
    throw new Error('A colour picker part must be inside ColourPickerRoot.')
  return state
}

/** The hue kept when a colour has none of its own (grey, black), so dragging back out of grey does not jump to red. */
function hueKeeping(own: Hsv, next: Hsv): Hsv {
  return {
    h: next.s === 0 || next.v === 0 ? own.h : next.h,
    s: next.s,
    v: next.v,
  }
}

interface ColourPickerRootProps {
  colour: Rgba
  /** The colour the picker was opened on, shown beside the new one. */
  original: Rgba | undefined
  onChange: (colour: Rgba) => void
  children: React.ReactNode
}

/** Holds a colour picker's state for the parts inside it, which the caller arranges. */
export function ColourPickerRoot({
  colour,
  original,
  onChange,
  children,
}: ColourPickerRootProps): React.JSX.Element {
  const [hsv, setOwnHsv] = useState<Hsv>(() => rgbToHsv(colour))

  useEffect(() => {
    setOwnHsv((own) => {
      const same = hsvToRgb(own)
      if (same.r === colour.r && same.g === colour.g && same.b === colour.b)
        return own
      return hueKeeping(own, rgbToHsv(colour))
    })
  }, [colour])

  const state = useMemo(
    (): ColourPickerState => ({
      colour,
      original,
      hsv,
      onChange,
      setHsv: (next, alpha = colour.alpha) => {
        setOwnHsv(next)
        onChange({ ...hsvToRgb(next), alpha })
      },
      setChannel: (channel, value) => {
        const next = { ...colour, [channel]: value }
        setOwnHsv((own) => hueKeeping(own, rgbToHsv(next)))
        onChange(next)
      },
    }),
    [colour, original, hsv, onChange],
  )

  return (
    <ColourPickerContext value={state}>
      <div className="flex flex-col gap-3">{children}</div>
    </ColourPickerContext>
  )
}

const BLACK: Rgba = { r: 0, g: 0, b: 0, alpha: 1 }

/** A colour picker for the colour control it is in, inside its swatch: the parts inside it change the control's colour, and show the colour the swatch was opened on as the current one. */
export function SwatchPicker({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  const { colour, setColour } = useColourControl()
  const original = use(OpenedColourContext)
  return (
    <ColourPickerRoot
      colour={colour ?? BLACK}
      original={original}
      onChange={setColour}
    >
      {children}
    </ColourPickerRoot>
  )
}

/** The saturation and brightness area. */
export function SaturationBrightness(): React.JSX.Element {
  const { hsv, setHsv } = usePicker()

  function handleChange(s: number, v: number): void {
    setHsv({ ...hsv, s, v })
  }

  return <SaturationArea hsv={hsv} onChange={handleChange} />
}

/** The hue, as a rainbow slider. */
export function HueSlider(): React.JSX.Element {
  const { hsv, setHsv } = usePicker()

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setHsv({ ...hsv, h: Number(event.target.value) })
  }

  return (
    <input
      type="range"
      aria-label="Hue"
      min={0}
      max={HUE_MAX}
      step={1}
      value={Math.round(hsv.h)}
      className={RANGE_CLASSES}
      style={{
        background:
          'linear-gradient(to right, #f00, #ff0, #0f0, #0ff, #00f, #f0f, #f00)',
      }}
      onChange={handleChange}
    />
  )
}

/** The opacity, as a slider from see-through to the colour. */
export function OpacitySlider(): React.JSX.Element {
  const { colour, onChange } = usePicker()

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    onChange({ ...colour, alpha: Number(event.target.value) / PERCENT })
  }

  return (
    <input
      type="range"
      aria-label="Opacity"
      min={0}
      max={PERCENT}
      step={1}
      value={Math.round(colour.alpha * PERCENT)}
      className={RANGE_CLASSES}
      style={{
        background: `linear-gradient(to right, rgba(${colour.r},${colour.g},${colour.b},0), rgb(${colour.r},${colour.g},${colour.b})), ${checkerboard(CHECKER_SQUARE)}`,
      }}
      onChange={handleChange}
    />
  )
}

function Preview({
  label,
  colour,
}: {
  label: string
  colour: Rgba | undefined
}): React.JSX.Element {
  return (
    <div className="flex flex-1 flex-col items-center gap-1">
      <span className="text-caption text-muted-foreground">{label}</span>
      <span
        role="img"
        aria-label={`${label} colour`}
        className="h-10 w-full rounded-md border border-border"
        style={{
          background: colourOverChecker(colour, CHECKER_SQUARE),
        }}
      />
    </div>
  )
}

/** The new colour beside the one the picker was opened on. */
export function ColourPreviews(): React.JSX.Element {
  const { colour, original } = usePicker()
  return (
    <div className="flex gap-3">
      <Preview label="New" colour={colour} />
      <Preview label="Current" colour={original} />
    </div>
  )
}

/** The picker's typed fields, two to a row, in the order given. */
export function ColourFields({
  children,
}: {
  children: React.ReactNode
}): React.JSX.Element {
  return <div className="grid grid-cols-2 gap-x-4 gap-y-2">{children}</div>
}

/** The colour as hex. */
export function HexInput(): React.JSX.Element {
  const { colour, onChange } = usePicker()
  return <HexField colour={colour} onChange={onChange} />
}

/** The opacity as a percentage. */
export function OpacityInput(): React.JSX.Element {
  const { colour, onChange } = usePicker()

  function handleCommit(value: number): void {
    onChange({ ...colour, alpha: value / PERCENT })
  }

  return (
    <NumberField
      label="Opacity"
      value={Math.round(colour.alpha * PERCENT)}
      min={0}
      max={PERCENT}
      unit="%"
      onCommit={handleCommit}
    />
  )
}

/** One of red, green and blue, from 0 to 255. */
export function ChannelInput({
  channel,
}: {
  channel: Channel
}): React.JSX.Element {
  const { colour, setChannel } = usePicker()

  function handleCommit(value: number): void {
    setChannel(channel, value)
  }

  return (
    <NumberField
      label={CHANNEL_LABELS[channel]}
      value={colour[channel]}
      min={0}
      max={BYTE_MAX}
      onCommit={handleCommit}
    />
  )
}

/** The hue in degrees. */
export function HueInput(): React.JSX.Element {
  const { hsv, setHsv } = usePicker()

  function handleCommit(h: number): void {
    setHsv({ ...hsv, h })
  }

  return (
    <NumberField
      label="Hue"
      value={Math.round(hsv.h)}
      min={0}
      max={HUE_MAX}
      unit="°"
      onCommit={handleCommit}
    />
  )
}

/** The saturation as a percentage. */
export function SaturationInput(): React.JSX.Element {
  const { hsv, setHsv } = usePicker()

  function handleCommit(s: number): void {
    setHsv({ ...hsv, s: s / PERCENT })
  }

  return (
    <NumberField
      label="Saturation"
      value={Math.round(hsv.s * PERCENT)}
      min={0}
      max={PERCENT}
      unit="%"
      onCommit={handleCommit}
    />
  )
}

/** The brightness as a percentage. */
export function BrightnessInput(): React.JSX.Element {
  const { hsv, setHsv } = usePicker()

  function handleCommit(v: number): void {
    setHsv({ ...hsv, v: v / PERCENT })
  }

  return (
    <NumberField
      label="Brightness"
      value={Math.round(hsv.v * PERCENT)}
      min={0}
      max={PERCENT}
      unit="%"
      onCommit={handleCommit}
    />
  )
}
