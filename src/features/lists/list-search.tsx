import { RiSearchLine } from '@remixicon/react'
import { useState } from 'react'
import { useDebouncedCallback } from 'use-debounce'

import { Input } from '@/components/ui/input'

/** Long enough for the next letter of a word, so a search is asked for once it is typed. */
const TYPING_MS = 250

interface ListSearchProps {
  label: string
  /** The search in force. */
  value: string
  /** Told what was typed, once the typing pauses. */
  onSearch: (value: string) => void
}

/** The search box of a list. */
export function ListSearch({
  label,
  value,
  onSearch,
}: ListSearchProps): React.JSX.Element {
  const [typed, setTyped] = useState(value)
  const [inForce, setInForce] = useState(value)
  const search = useDebouncedCallback(onSearch, TYPING_MS)

  // Changed from elsewhere, such as by the back button.
  if (inForce !== value) {
    setInForce(value)
    if (!search.isPending()) setTyped(value)
  }

  function handleChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setTyped(event.target.value)
    search(event.target.value)
  }

  return (
    <div className="relative">
      <RiSearchLine
        aria-hidden="true"
        className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground"
      />
      <Input
        type="search"
        aria-label={label}
        placeholder={label}
        className="pl-8"
        value={typed}
        onChange={handleChange}
      />
    </div>
  )
}
