import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const COPIED = 'Copied.'
const NOT_COPIED = 'It could not be copied. Select it and copy it yourself.'

interface CopyFieldProps {
  label: string
  value: string
  /** Moves to the text when it appears, so it is read out and ready to copy. */
  autoFocus?: boolean
}

/** Text to take somewhere else, with a button that copies it. */
export function CopyField({
  label,
  value,
  autoFocus = false,
}: CopyFieldProps): React.JSX.Element {
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [outcome, setOutcome] = useState('')

  useEffect(() => {
    if (autoFocus) input.current?.focus()
  }, [autoFocus])

  const handleFocus = useCallback(
    (event: React.FocusEvent<HTMLInputElement>): void => {
      event.target.select()
    },
    [],
  )
  const handleCopy = useCallback((): void => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(value)
        setOutcome(COPIED)
      } catch {
        setOutcome(NOT_COPIED)
        input.current?.focus()
      }
    })()
  }, [value])

  return (
    <div className="flex flex-col gap-2">
      <Label htmlFor={inputId}>{label}</Label>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={inputId}
          className="font-mono"
          readOnly
          value={value}
          onFocus={handleFocus}
        />
        <Button type="button" size="sm" variant="outline" onClick={handleCopy}>
          Copy
        </Button>
      </div>
      <p
        role="status"
        className="text-caption text-muted-foreground empty:hidden"
      >
        {outcome}
      </p>
    </div>
  )
}
