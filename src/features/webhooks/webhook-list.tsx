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
import type { WebhookView } from '@/features/webhooks/webhook'
import { WebhookRow } from '@/features/webhooks/webhook-row'
import {
  removeWebhookOptions,
  webhooksQuery,
} from '@/features/webhooks/webhooks-queries'
import { errorMessage } from '@/lib/error-message'

const LOAD_FAILED = 'Your webhooks could not be loaded.'
const REMOVE_FAILED = 'The webhook could not be removed.'

interface RemoveWebhookDialogProps {
  webhook: WebhookView
  onOpenChange: (open: boolean) => void
  onConfirm: () => void
}

/** Asks before removing a webhook, whose app hears nothing more. */
function RemoveWebhookDialog({
  webhook,
  onOpenChange,
  onConfirm,
}: RemoveWebhookDialogProps): React.JSX.Element {
  return (
    <AlertDialog open onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Remove this webhook?</AlertDialogTitle>
          <AlertDialogDescription className="break-words">
            {webhook.url} is told nothing more, and its messages are deleted.
            This cannot be undone.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Keep it</AlertDialogCancel>
          <AlertDialogAction onClick={onConfirm}>
            Remove webhook
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  )
}

/** The person's webhooks. */
export function WebhookList(): React.JSX.Element {
  const { data: webhooks, isError, error } = useQuery(webhooksQuery)
  const remove = useMutation(removeWebhookOptions(useQueryClient()))
  const { mutate } = remove
  const [asking, setAsking] = useState<WebhookView | null>(null)

  const handleOpenChange = useCallback((open: boolean): void => {
    if (!open) setAsking(null)
  }, [])
  const handleConfirm = useCallback((): void => {
    if (asking !== null) mutate(asking.id)
    setAsking(null)
  }, [asking, mutate])

  return (
    <section aria-label="Your webhooks" className="flex flex-col gap-1">
      <h3 className="text-body-md font-medium">Your webhooks</h3>
      {isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(error, LOAD_FAILED)}
        </p>
      )}
      {remove.isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(remove.error, REMOVE_FAILED)}
        </p>
      )}
      {webhooks === undefined && !isError && (
        <p role="status" className="text-caption text-muted-foreground">
          Loading your webhooks…
        </p>
      )}
      {webhooks?.length === 0 && (
        <p className="text-caption text-muted-foreground">
          You have no webhooks.
        </p>
      )}
      <ul className="divide-y">
        {webhooks?.map((webhook) => (
          <WebhookRow key={webhook.id} webhook={webhook} onRemove={setAsking} />
        ))}
      </ul>
      {asking !== null && (
        <RemoveWebhookDialog
          webhook={asking}
          onOpenChange={handleOpenChange}
          onConfirm={handleConfirm}
        />
      )}
    </section>
  )
}
