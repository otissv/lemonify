import { useEffect, useId, useState } from 'react'

import { Input } from '@/components/ui/input'
import { formatHex, parseHexText } from '@/features/colour/colour-value'
import type { Rgba } from '@/features/colour/colour-value'

interface NumberFieldProps {
  label: string
  value: number
  min: number
  max: number
  unit?: string
  onCommit: (value: number) => void
}

/** A whole-number field that takes what is typed once it is in range, and shows the real value when it changes elsewhere. */
export function NumberField({
  label,
  value,
  min,
  max,
  unit,
  onCommit,
}: NumberFieldProps): React.JSX.Element {
  const id = useId()
  const [text, setText] = useState(String(value))

  useEffect(() => {
    setText((typed) =>
      typed.trim() !== '' && Number(typed) === value ? typed : String(value),
    )
  }, [value])

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value
    setText(next)
    const number = Number(next)
    if (
      next.trim() !== '' &&
      Number.isInteger(number) &&
      number >= min &&
      number <= max
    )
      onCommit(number)
  }

  function handleBlur(): void {
    setText(String(value))
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="w-4 text-caption text-muted-foreground">
        {label.at(0)}
      </label>
      <Input
        id={id}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        aria-label={label}
        className="h-8 px-2"
        value={text}
        onChange={handleChange}
        onBlur={handleBlur}
      />
      {unit && (
        <span className="w-3 text-caption text-muted-foreground">{unit}</span>
      )}
    </div>
  )
}

const FULL_HEX_LENGTHS = [6, 8]

/** A hex colour. Six or eight digits take effect as they are typed; three or four (shorthand) when the field is left. */
export function HexField({
  colour,
  onChange,
}: {
  colour: Rgba
  onChange: (colour: Rgba) => void
}): React.JSX.Element {
  const id = useId()
  const hex = formatHex(colour)
  const [text, setText] = useState(hex.slice(1))

  useEffect(() => {
    setText((typed) => {
      const parsed = parseHexText(typed)
      return parsed && formatHex(parsed) === hex ? typed : hex.slice(1)
    })
  }, [hex])

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value.replace(/^#/, '')
    setText(next)
    if (!FULL_HEX_LENGTHS.includes(next.length)) return
    const parsed = parseHexText(next)
    if (parsed) onChange(parsed)
  }

  function handleBlur(): void {
    const parsed = parseHexText(text)
    if (parsed) onChange(parsed)
    setText((parsed ? formatHex(parsed) : hex).slice(1))
  }

  return (
    <div className="flex items-center gap-2">
      <label htmlFor={id} className="w-4 text-caption text-muted-foreground">
        #
      </label>
      <Input
        id={id}
        aria-label="Hex"
        spellCheck={false}
        maxLength={8}
        className="h-8 px-2 font-mono"
        value={text}
        onChange={handleChange}
        onBlur={handleBlur}
      />
    </div>
  )
}
