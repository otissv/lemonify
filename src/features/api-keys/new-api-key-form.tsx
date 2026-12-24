import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { AccessChoices } from '@/features/api-keys/access-choices'
import { KeyAccess, MAX_KEY_NAME_LENGTH } from '@/features/api-keys/api-key'
import type { NewApiKey } from '@/features/api-keys/api-key'

const ACCESS_NOTES: Readonly<Record<KeyAccess, string>> = {
  [KeyAccess.Read]: 'Reads everything of yours and changes nothing.',
  [KeyAccess.Full]: 'Does all you can do, but for your keys and your account.',
}

interface NewApiKeyFormProps {
  pending: boolean
  /** Why the last one was refused, if it was. */
  problem: string | undefined
  onCreate: (asked: NewApiKey) => void
}

/** Asks for a new key's name and what it may do. */
export function NewApiKeyForm({
  pending,
  problem,
  onCreate,
}: NewApiKeyFormProps): React.JSX.Element {
  const nameId = useId()
  const problemId = useId()
  const [name, setName] = useState('')
  const [access, setAccess] = useState<KeyAccess>(KeyAccess.Read)

  const handleName = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      setName(event.target.value)
    },
    [],
  )
  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      onCreate({ name, access })
    },
    [access, name, onCreate],
  )

  return (
    <form
      aria-label="New key"
      className="flex flex-col gap-3"
      onSubmit={handleSubmit}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={nameId}>Name</Label>
        <Input
          id={nameId}
          value={name}
          maxLength={MAX_KEY_NAME_LENGTH}
          placeholder="What will use it, such as Backup script"
          autoComplete="off"
          required
          aria-describedby={problem === undefined ? undefined : problemId}
          onChange={handleName}
        />
      </div>
      <AccessChoices
        label="What the key may do"
        notes={ACCESS_NOTES}
        value={access}
        onValueChange={setAccess}
      />
      {problem !== undefined && (
        <p
          id={problemId}
          role="alert"
          className="text-caption text-destructive"
        >
          {problem}
        </p>
      )}
      <Button type="submit" size="sm" className="self-end" disabled={pending}>
        Make key
      </Button>
    </form>
  )
}
