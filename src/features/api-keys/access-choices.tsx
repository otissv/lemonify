import { useCallback, useId } from 'react'

import { Label } from '@/components/ui/label'
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group'
import { KeyAccess } from '@/features/api-keys/api-key'

export const ACCESS_LABELS: Readonly<Record<KeyAccess, string>> = {
  [KeyAccess.Read]: 'Read only',
  [KeyAccess.Full]: 'Full access',
}

interface AccessChoicesProps {
  label: string
  /** What each choice lets happen. */
  notes: Readonly<Record<KeyAccess, string>>
  value: KeyAccess
  onValueChange: (access: KeyAccess) => void
}

/** What something that acts for the person may do. */
export function AccessChoices({
  label,
  notes,
  value,
  onValueChange,
}: AccessChoicesProps): React.JSX.Element {
  const baseId = useId()
  const handleChange = useCallback(
    (chosen: string): void => {
      onValueChange(chosen === KeyAccess.Full ? KeyAccess.Full : KeyAccess.Read)
    },
    [onValueChange],
  )
  return (
    <RadioGroup aria-label={label} value={value} onValueChange={handleChange}>
      {Object.values(KeyAccess).map((access) => {
        const itemId = `${baseId}-${access}`
        return (
          <div key={access} className="flex items-start gap-3">
            <RadioGroupItem id={itemId} value={access} className="mt-0.5" />
            <Label
              htmlFor={itemId}
              className="flex flex-col items-start gap-0.5"
            >
              <span>{ACCESS_LABELS[access]}</span>
              <span className="text-caption text-muted-foreground font-normal">
                {notes[access]}
              </span>
            </Label>
          </div>
        )
      })}
    </RadioGroup>
  )
}
