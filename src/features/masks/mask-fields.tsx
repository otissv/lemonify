import { useEffect, useId, useRef, useState } from 'react'

import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { clamp } from '@/lib/numbers'

/** What a field does with its value once it is committed, given the field's name: true when it was taken, false to put the field back. */
type Commit<Name extends string, Value> = (name: Name, value: Value) => boolean

interface CommittedText {
  text: string
  commit: () => void
  handleChange: (event: React.ChangeEvent<HTMLInputElement>) => void
  handleKeyDown: (event: React.KeyboardEvent<HTMLInputElement>) => void
}

/** A text field set when it is left or Enter is pressed, so typing is one undo entry; put back when the value is not taken. */
function useCommittedText<Value>(
  committed: string,
  parse: (text: string) => Value | undefined,
  same: (value: Value) => boolean,
  onCommit: (value: Value) => boolean,
  shown: (value: Value) => string,
): CommittedText {
  const [text, setText] = useState(committed)
  /** What was last sent and not yet given back as `committed`, so leaving the field after Enter sends it once. */
  const sent = useRef<string>(undefined)

  useEffect(() => {
    setText(committed)
    sent.current = undefined
  }, [committed])

  function commit(): void {
    const value = parse(text)
    if (value === undefined) {
      setText(committed)
      return
    }
    const written = shown(value)
    setText(written)
    if (same(value) || written === sent.current) return
    if (onCommit(value)) sent.current = written
    else setText(committed)
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setText(event.target.value)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLInputElement>): void {
    if (event.key === 'Enter') commit()
  }

  return { text, commit, handleChange, handleKeyDown }
}

interface MaskNumberFieldProps<Name extends string> {
  name: Name
  label: string
  value: number
  min?: number
  max?: number
  onCommit: Commit<Name, number>
}

/** One number of a mask, kept between `min` and `max`, set when the field is left or Enter is pressed. */
export function MaskNumberField<Name extends string>({
  name,
  label,
  value,
  min = Number.NEGATIVE_INFINITY,
  max = Number.POSITIVE_INFINITY,
  onCommit,
}: MaskNumberFieldProps<Name>): React.JSX.Element {
  const id = useId()
  const field = useCommittedText(
    String(value),
    (text) => {
      const parsed = Number(text)
      if (text.trim() === '' || !Number.isFinite(parsed)) return undefined
      return clamp(parsed, min, max)
    },
    (next) => next === value,
    (next) => onCommit(name, next),
    String,
  )
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        type="number"
        inputMode="decimal"
        min={Number.isFinite(min) ? min : undefined}
        max={Number.isFinite(max) ? max : undefined}
        value={field.text}
        onChange={field.handleChange}
        onBlur={field.commit}
        onKeyDown={field.handleKeyDown}
      />
    </div>
  )
}

interface MaskTextFieldProps<Name extends string, Value> {
  name: Name
  label: string
  value: Value
  format: (value: Value) => string
  parse: (text: string) => Value | undefined
  onCommit: Commit<Name, Value>
}

/** A mask's value written as text, such as a curve's points, set when the field is left or Enter is pressed. */
export function MaskTextField<Name extends string, Value>({
  name,
  label,
  value,
  format,
  parse,
  onCommit,
}: MaskTextFieldProps<Name, Value>): React.JSX.Element {
  const id = useId()
  const committed = format(value)
  const field = useCommittedText(
    committed,
    parse,
    (next) => format(next) === committed,
    (next) => onCommit(name, next),
    format,
  )
  return (
    <div className="flex flex-col gap-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input
        id={id}
        value={field.text}
        onChange={field.handleChange}
        onBlur={field.commit}
        onKeyDown={field.handleKeyDown}
      />
    </div>
  )
}

interface MaskChoiceProps<Value extends string> {
  label: string
  value: Value
  choices: ReadonlyArray<{ value: Value; label: string }>
  onChoose: (value: Value) => void
}

function ChoiceItem({
  value,
  label,
}: {
  value: string
  label: string
}): React.JSX.Element {
  const id = useId()
  return (
    <div className="flex items-center gap-2">
      <RadioGroupItem id={id} value={value} />
      <Label htmlFor={id}>{label}</Label>
    </div>
  )
}

/** One of a few choices for a mask, such as how a part joins. */
export function MaskChoice<Value extends string>({
  label,
  value,
  choices,
  onChoose,
}: MaskChoiceProps<Value>): React.JSX.Element {
  const id = useId()

  function handleValueChange(next: string): void {
    const chosen = choices.find((choice) => choice.value === next)
    if (chosen !== undefined && chosen.value !== value) onChoose(chosen.value)
  }

  return (
    <div className="flex flex-col gap-2">
      <Label id={id}>{label}</Label>
      <RadioGroup
        aria-labelledby={id}
        value={value}
        onValueChange={handleValueChange}
        className="flex flex-wrap gap-3"
      >
        {choices.map((choice) => (
          <ChoiceItem key={choice.value} {...choice} />
        ))}
      </RadioGroup>
    </div>
  )
}
