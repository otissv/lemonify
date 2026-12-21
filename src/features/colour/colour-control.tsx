import { RiSipLine } from '@remixicon/react'
import { useEffect, useId, useMemo, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  ColourControlContext,
  OpenedColourContext,
  useColourControl,
} from '@/features/colour/colour-context'
import type { ColourControlState } from '@/features/colour/colour-context'
import { useColourPickStore } from '@/features/colour/colour-pick'
import { parseColourText } from '@/features/colour/colour-text'
import { formatHex } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'
import { colourOverChecker } from '@/features/colour/colour-style'
import { cn } from '@/lib/utils'

const SWATCH_SQUARE = 8
const NO_PICTURE = 'Open a picture to pick a colour from it.'

function sameColour(a: Rgba | undefined, b: Rgba | undefined): boolean {
  if (a === undefined || b === undefined) return a === b
  return formatHex(a) === formatHex(b)
}

interface ColourRootProps {
  colour: Rgba | undefined
  onChange: (colour: Rgba) => void
  /** Clears the colour; leave it out where a colour is required. */
  onClear?: () => void
  children: React.ReactNode
}

/**
 * A colour control, holding the colour for the parts inside it, which the
 * caller arranges: a swatch with its picker, the text box, the eyedropper
 * and the clear button. It knows nothing of what the colour is for.
 */
export function ColourRoot({
  colour,
  onChange,
  onClear,
  children,
}: ColourRootProps): React.JSX.Element {
  const state = useMemo(
    (): ColourControlState => ({ colour, setColour: onChange, clear: onClear }),
    [colour, onChange, onClear],
  )
  return (
    <ColourControlContext value={state}>
      <div className="flex items-center gap-2">{children}</div>
    </ColourControlContext>
  )
}

interface ColourSwatchProps {
  /** What the colour is, such as Background; the button and the popover are called "<label> picker". */
  label: string
  /** Sizes the swatch where it sits in a smaller place. */
  className?: string
  /** The picker the swatch opens, such as ColourPicker. */
  children: React.ReactNode
}

/** A swatch of the colour that opens a picker beside it, keeping the colour it was opened on to show as the current one. */
export function ColourSwatch({
  label,
  className,
  children,
}: ColourSwatchProps): React.JSX.Element {
  const { colour } = useColourControl()
  const [opened, setOpened] = useState<Rgba | undefined>(undefined)

  function handleOpenChange(open: boolean): void {
    setOpened(open ? colour : undefined)
  }

  return (
    <Popover onOpenChange={handleOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-label={`${label} picker`}
          className={cn(
            'size-9 shrink-0 cursor-pointer overflow-hidden rounded-md border border-input p-0 focus-visible:ring-[3px] focus-visible:ring-ring/50 focus-visible:outline-none',
            className,
          )}
        >
          <span
            className="block size-full"
            style={{ background: colourOverChecker(colour, SWATCH_SQUARE) }}
          />
        </button>
      </PopoverTrigger>
      <PopoverContent className="w-72" aria-label={`${label} picker`}>
        <OpenedColourContext value={opened}>{children}</OpenedColourContext>
      </PopoverContent>
    </Popover>
  )
}

type ColourTextProps = Omit<
  React.ComponentProps<typeof Input>,
  'value' | 'onChange' | 'defaultValue' | 'type'
>

/**
 * The colour as text, typed as `rgb 255, 128, 0`, `hsb 17, 49, 100`
 * (either with an optional opacity from 0 to 1), hex or a colour name.
 * What is typed takes effect once it is a colour, and is marked while it is
 * not; emptying it clears the colour where that is allowed. A colour changed
 * elsewhere shows as hex.
 */
export function ColourText({
  placeholder = 'rgb 255, 128, 0 · hsb 30, 100, 100 · #ff8000',
  'aria-invalid': invalid,
  ...props
}: ColourTextProps): React.JSX.Element {
  const { colour, setColour, clear } = useColourControl()
  const [text, setText] = useState(colour ? formatHex(colour) : '')

  useEffect(() => {
    setText((typed) => {
      if (sameColour(parseColourText(typed), colour)) return typed
      return colour ? formatHex(colour) : ''
    })
  }, [colour])

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value
    setText(next)
    if (next.trim() === '') {
      clear?.()
      return
    }
    const parsed = parseColourText(next)
    if (parsed !== undefined) setColour(parsed)
  }

  function handleBlur(): void {
    if (text.trim() === '' && colour !== undefined) setText(formatHex(colour))
  }

  const unreadable = text.trim() !== '' && parseColourText(text) === undefined
  return (
    <Input
      {...props}
      data-slot="colour-text"
      spellCheck={false}
      placeholder={placeholder}
      value={text}
      aria-invalid={invalid === true || unreadable ? true : undefined}
      onChange={handleChange}
      onBlur={handleBlur}
    />
  )
}

/** Picks the colour from the picture on screen at the next click; a second press stops. Unusable, saying why, while no picture is on screen. */
export function ColourEyedropper(): React.JSX.Element {
  const id = useId()
  const reasonId = useId()
  const { setColour } = useColourControl()
  const waiting = useColourPickStore((state) => state.owner === id)
  const available = useColourPickStore((state) => state.surfaces > 0)
  const start = useColourPickStore((state) => state.start)
  const cancel = useColourPickStore((state) => state.cancel)

  useEffect(() => () => cancel(id), [cancel, id])

  function handleClick(): void {
    if (waiting) cancel(id)
    else start(id, setColour)
  }

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label="Pick a colour from the picture"
        aria-describedby={available ? undefined : reasonId}
        title={available ? 'Pick a colour from the picture' : NO_PICTURE}
        aria-pressed={waiting}
        disabled={!available}
        className="shrink-0 aria-pressed:bg-muted"
        onClick={handleClick}
      >
        <RiSipLine aria-hidden="true" />
      </Button>
      {!available && (
        <span id={reasonId} hidden>
          {NO_PICTURE}
        </span>
      )}
    </>
  )
}

/** Clears the colour; shown only while there is one and it may be cleared. */
export function ColourClear({
  label,
}: {
  label: string
}): React.JSX.Element | null {
  const { colour, clear } = useColourControl()
  if (clear === undefined || colour === undefined) return null
  return (
    <Button
      type="button"
      variant="ghost"
      size="xs"
      aria-label={`Clear ${label}`}
      onClick={clear}
    >
      Clear
    </Button>
  )
}
