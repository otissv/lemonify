import { useCallback, useEffect, useId, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

const COPIED = 'Copied.'
const NOT_COPIED = 'It could not be copied. Select it and copy it yourself.'

interface MadeApiKeyPanelProps {
  name: string
  token: string
  onDone: () => void
}

/** The key that was just made, the one time it can be seen. */
export function MadeApiKeyPanel({
  name,
  token,
  onDone,
}: MadeApiKeyPanelProps): React.JSX.Element {
  const inputId = useId()
  const input = useRef<HTMLInputElement>(null)
  const [outcome, setOutcome] = useState('')

  useEffect(() => {
    input.current?.focus()
  }, [])

  const handleFocus = useCallback(
    (event: React.FocusEvent<HTMLInputElement>): void => {
      event.target.select()
    },
    [],
  )
  const handleCopy = useCallback((): void => {
    void (async () => {
      try {
        await navigator.clipboard.writeText(token)
        setOutcome(COPIED)
      } catch {
        setOutcome(NOT_COPIED)
        input.current?.focus()
      }
    })()
  }, [token])

  return (
    <section
      aria-label="Your new key"
      className="flex flex-col gap-3 rounded-md border p-3"
    >
      <Label htmlFor={inputId}>The key {name}</Label>
      <div className="flex gap-2">
        <Input
          ref={input}
          id={inputId}
          className="font-mono"
          readOnly
          value={token}
          onFocus={handleFocus}
        />
        <Button type="button" size="sm" variant="outline" onClick={handleCopy}>
          Copy
        </Button>
      </div>
      <p className="text-caption">
        Copy it now and keep it somewhere safe. It cannot be shown again.
      </p>
      <div className="flex items-center gap-3">
        <p role="status" className="flex-1 text-caption text-muted-foreground">
          {outcome}
        </p>
        <Button type="button" size="sm" onClick={onDone}>
          Done
        </Button>
      </div>
    </section>
  )
}
