import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'

import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { KeyAccess } from '@/features/api-keys/api-key'
import type { ApiKeyView } from '@/features/api-keys/api-key'
import {
  apiKeysQuery,
  cancelApiKeyOptions,
} from '@/features/api-keys/api-keys-queries'
import { errorMessage } from '@/lib/error-message'
import { relativeTime } from '@/lib/relative-time'

const LOAD_FAILED = 'Your keys could not be loaded.'
const CANCEL_FAILED = 'The key could not be cancelled.'

export const ACCESS_LABELS: Readonly<Record<KeyAccess, string>> = {
  [KeyAccess.Read]: 'Read only',
  [KeyAccess.Full]: 'Full access',
}

function usedText(lastUsedAt: string | null): string {
  return lastUsedAt === null
    ? 'Never used'
    : `Last used ${relativeTime(lastUsedAt, new Date())}`
}

interface ApiKeyRowProps {
  apiKey: ApiKeyView
  onCancel: (apiKey: ApiKeyView) => void
}

function ApiKeyRow({ apiKey, onCancel }: ApiKeyRowProps): React.JSX.Element {
  const { name, access, start, lastUsedAt } = apiKey
  const handleCancel = useCallback((): void => {
    onCancel(apiKey)
  }, [apiKey, onCancel])

  return (
    <li className="flex items-center gap-3 py-2">
      <div className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="truncate text-body-md" title={name}>
          {name}
        </span>
        <span className="text-caption text-muted-foreground">
          <code>{start}…</code> · {ACCESS_LABELS[access]} ·{' '}
          {usedText(lastUsedAt)}
        </span>
      </div>
      <Button
        variant="outline"
        size="sm"
        aria-label={`Cancel the key ${name}`}
        onClick={handleCancel}
      >
        Cancel key
      </Button>
    </li>
  )
}

interface CancelKeyDialogProps {
  apiKey: ApiKeyView
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** Asks before cancelling a key, which stops what uses it and cannot be undone. */
function CancelKeyDialog({
  apiKey,
  onOpenChange,
  onConfirm,
}: CancelKeyDialogProps): React.JSX.Element {
  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Cancel the key {apiKey.name}?</AlertDialogTitle>
          <AlertDialogDescription>
            Apps and scripts that use it stop working at once. This cannot be
            undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>Cancel key</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The person's keys, each with a way to cancel it. */
export function ApiKeyList(): React.JSX.Element {
  const { data: keys, isError, error } = useQuery(apiKeysQuery)
  const cancel = useMutation(cancelApiKeyOptions(useQueryClient()))
  const { mutate } = cancel
  const [asking, setAsking] = useState<ApiKeyView | null>(null)

  const handleOpenChange = useCallback((open: boolean): void => {
    if (!open) setAsking(null)
  }, [])

  const handleConfirm = useCallback((): void => {
    if (asking !== null) mutate(asking.id)
    setAsking(null)
  }, [asking, mutate])

  return (
    <section aria-label="Your keys" className="flex flex-col gap-1">
      <h3 className="text-body-md font-medium">Your keys</h3>
      {isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {cancel.isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(cancel.error, CANCEL_FAILED)}
        </p>
      )}
      {keys === undefined && !isError && (
        <p role="status" className="text-caption text-muted-foreground">
          Loading your keys…
        </p>
      )}
      {keys?.length === 0 && (
        <p className="text-caption text-muted-foreground">You have no keys.</p>
      )}
      <ul className="divide-y">
        {keys?.map((key) => (
          <ApiKeyRow key={key.id} apiKey={key} onCancel={setAsking} />
        ))}
      </ul>
      {asking !== null && (
        <CancelKeyDialog
          apiKey={asking}
          onOpenChange={handleOpenChange}
          onConfirm={handleConfirm}
        />
      )}
    </section>
  )
}
