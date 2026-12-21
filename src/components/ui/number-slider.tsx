'use client'

import { Slider as SliderPrimitive } from 'radix-ui'
import { createContext, useContext, useEffect, useId, useState } from 'react'

import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'

interface NumberSliderContextValue {
  label: string
  labelId: string
  value: number | undefined
  min: number
  max: number
  step: number
  onValueChange: (value: number) => void
  onValueCommit: ((value: number) => void) | undefined
}

const NumberSliderContext = createContext<NumberSliderContextValue | null>(null)

class NumberSliderContextError extends Error {
  constructor(part: string) {
    super(`${part} must be inside a NumberSlider`)
    this.name = 'NumberSliderContextError'
  }
}

function useNumberSlider(part: string): NumberSliderContextValue {
  const context = useContext(NumberSliderContext)
  if (context === null) throw new NumberSliderContextError(part)
  return context
}

/** Rounds to the step's decimals so a fractional step does not print 0.30000000000000004. */
function roundToStep(value: number, step: number): number {
  const decimals = step >= 1 ? 0 : Math.ceil(-Math.log10(step))
  return Number((Math.round(value / step) * step).toFixed(decimals))
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value))
}

interface NumberSliderProps {
  /** Names the slider and its box for assistive technology. */
  label: string
  /** Undefined while the setting is unset; the box is then empty and the thumb sits at min. */
  value: number | undefined
  min: number
  max: number
  step?: number
  onValueChange: (value: number) => void
  /** Called once a value is settled: a slider move let go, a key step, or a value typed and committed. */
  onValueCommit?: (value: number) => void
  className?: string
  children: React.ReactNode
}

/** A number set with a slider and a box, assembled from its parts. */
function NumberSlider({
  label,
  value,
  min,
  max,
  step = 1,
  onValueChange,
  onValueCommit,
  className,
  children,
}: NumberSliderProps): React.JSX.Element {
  const labelId = useId()
  return (
    <NumberSliderContext
      value={{
        label,
        labelId,
        value,
        min,
        max,
        step,
        onValueChange,
        onValueCommit,
      }}
    >
      <div
        data-slot="number-slider"
        className={cn('flex flex-col gap-1', className)}
      >
        {children}
      </div>
    </NumberSliderContext>
  )
}

/** The row above the track that holds the label and the box. */
function NumberSliderHeader({
  className,
  children,
}: {
  className?: string
  children: React.ReactNode
}): React.JSX.Element {
  return (
    <div className={cn('flex items-center justify-between gap-2', className)}>
      {children}
    </div>
  )
}

function NumberSliderLabel(): React.JSX.Element {
  const { label, labelId } = useNumberSlider('NumberSliderLabel')
  return <Label id={labelId}>{label}</Label>
}

interface NumberSliderInputProps {
  /** Shown after the box; never typed. */
  unit?: string
  placeholder?: string
  /** A larger limit for typing than the slider reaches, such as a size the slider stops short of. */
  max?: number
}

/** The value as a box to type into; it commits on Enter or blur and goes back on Escape. */
function NumberSliderInput({
  unit,
  placeholder,
  max: typedMax,
}: NumberSliderInputProps): React.JSX.Element {
  const {
    label,
    value,
    min,
    max: sliderMax,
    step,
    onValueChange,
    onValueCommit,
  } = useNumberSlider('NumberSliderInput')
  const max = typedMax ?? sliderMax
  const shown = value === undefined ? '' : String(value)
  const [draft, setDraft] = useState(shown)

  useEffect(() => {
    setDraft(shown)
  }, [shown])

  function commit(): void {
    const typed = Number.parseFloat(draft)
    if (draft.trim() === '' || Number.isNaN(typed)) {
      setDraft(shown)
      return
    }
    const next = roundToStep(clamp(typed, min, max), step)
    setDraft(String(next))
    if (next === value) return
    onValueChange(next)
    onValueCommit?.(next)
  }

  function nudge(direction: number): void {
    const from = value ?? min
    const next = roundToStep(clamp(from + direction * step, min, max), step)
    onValueChange(next)
    onValueCommit?.(next)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') commit()
    if (event.key === 'Escape') setDraft(shown)
    if (event.key === 'ArrowUp') nudge(1)
    if (event.key === 'ArrowDown') nudge(-1)
    if (
      event.key.startsWith('Arrow') &&
      event.key !== 'ArrowLeft' &&
      event.key !== 'ArrowRight'
    ) {
      event.preventDefault()
    }
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setDraft(event.target.value)
  }

  return (
    <span className="flex items-center gap-1 text-body-md text-muted-foreground">
      <input
        type="text"
        inputMode="decimal"
        aria-label={`${label} value`}
        data-slot="number-slider-input"
        className="h-6 w-12 rounded-sm border border-input bg-transparent px-1 text-right text-body-md text-foreground tabular-nums outline-none placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/50 dark:bg-input/30"
        value={draft}
        placeholder={placeholder}
        onChange={handleChange}
        onBlur={commit}
        onKeyDown={handleKeyDown}
      />
      {unit ? <span aria-hidden="true">{unit}</span> : null}
    </span>
  )
}

/** The track, with a triangle under it that points at the value. */
function NumberSliderTrack(
  props: Pick<
    React.ComponentProps<typeof SliderPrimitive.Root>,
    'aria-describedby' | 'aria-invalid' | 'aria-required'
  >,
): React.JSX.Element {
  const {
    label,
    labelId,
    value,
    min,
    max,
    step,
    onValueChange,
    onValueCommit,
  } = useNumberSlider('NumberSliderTrack')

  function handleValueChange(values: Array<number>): void {
    const next = values.at(0)
    if (next !== undefined) onValueChange(roundToStep(next, step))
  }

  function handleValueCommit(values: Array<number>): void {
    const next = values.at(0)
    if (next !== undefined) onValueCommit?.(roundToStep(next, step))
  }

  return (
    <SliderPrimitive.Root
      data-slot="number-slider-track"
      aria-describedby={props['aria-describedby'] ?? labelId}
      aria-invalid={props['aria-invalid']}
      aria-required={props['aria-required']}
      min={min}
      max={Math.max(max, value ?? min)}
      step={step}
      value={[value ?? min]}
      onValueChange={handleValueChange}
      onValueCommit={handleValueCommit}
      className="relative flex h-4 w-full touch-none items-start select-none data-[disabled]:opacity-50"
    >
      <SliderPrimitive.Track className="relative h-1.5 w-full grow overflow-hidden rounded-full bg-muted">
        <SliderPrimitive.Range className="absolute h-full bg-primary" />
      </SliderPrimitive.Track>
      <SliderPrimitive.Thumb
        aria-label={label}
        data-slot="number-slider-thumb"
        className="relative block h-4 w-3 rounded-xs outline-none focus-visible:ring-2 focus-visible:ring-ring/50"
      >
        <span className="absolute inset-x-0 bottom-0 h-2 bg-primary [clip-path:polygon(50%_0,100%_100%,0_100%)]" />
      </SliderPrimitive.Thumb>
    </SliderPrimitive.Root>
  )
}

export {
  NumberSlider,
  NumberSliderHeader,
  NumberSliderInput,
  NumberSliderLabel,
  NumberSliderTrack,
}
