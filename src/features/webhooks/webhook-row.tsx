import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { describeWebhook } from '@/features/webhooks/describe-webhook'
import type { WebhookView } from '@/features/webhooks/webhook'
import { WebhookMessages } from '@/features/webhooks/webhook-messages'
import {
  testWebhookOptions,
  turnOnWebhookOptions,
} from '@/features/webhooks/webhooks-queries'
import { errorMessage } from '@/lib/error-message'

const TEST_FAILED = 'The test could not be sent.'
const TURN_ON_FAILED = 'The webhook could not be turned on.'

interface WebhookRowProps {
  webhook: WebhookView
  onRemove: (webhook: WebhookView) => void
}

/** One webhook: how it is doing, its messages, and what can be done with it. */
export function WebhookRow({
  webhook,
  onRemove,
}: WebhookRowProps): React.JSX.Element {
  const { id, url, turnedOffAt } = webhook
  const client = useQueryClient()
  const test = useMutation(testWebhookOptions(client))
  const turnOn = useMutation(turnOnWebhookOptions(client))
  const { mutate: sendTest } = test
  const { mutate: startAgain } = turnOn
  const [isShowingMessages, setIsShowingMessages] = useState(false)
  const messagesId = useId()

  const handleTest = useCallback((): void => {
    sendTest(id)
    setIsShowingMessages(true)
  }, [id, sendTest])
  const handleTurnOn = useCallback((): void => {
    startAgain(webhook)
  }, [startAgain, webhook])
  const handleMessages = useCallback((): void => {
    setIsShowingMessages((isShowing) => !isShowing)
  }, [])
  const handleRemove = useCallback((): void => {
    onRemove(webhook)
  }, [onRemove, webhook])

  return (
    <li aria-label={url} className="flex flex-col gap-2 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="truncate text-body-md" title={url}>
          {url}
        </span>
        <span className="text-caption text-muted-foreground">
          {describeWebhook(webhook, new Date())}
        </span>
      </div>
      <div className="flex flex-wrap gap-2">
        {turnedOffAt === null ? (
          <Button
            variant="outline"
            size="sm"
            disabled={test.isPending}
            onClick={handleTest}
          >
            Send a test
          </Button>
        ) : (
          <Button variant="outline" size="sm" onClick={handleTurnOn}>
            Turn on
          </Button>
        )}
        <Button
          variant="outline"
          size="sm"
          aria-expanded={isShowingMessages}
          aria-controls={isShowingMessages ? messagesId : undefined}
          onClick={handleMessages}
        >
          Messages
        </Button>
        <Button variant="outline" size="sm" onClick={handleRemove}>
          Remove
        </Button>
      </div>
      {test.isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(test.error, TEST_FAILED)}
        </p>
      )}
      {turnOn.isError && (
        <p role="alert" className="text-caption text-destructive">
          {errorMessage(turnOn.error, TURN_ON_FAILED)}
        </p>
      )}
      {isShowingMessages && <WebhookMessages id={messagesId} webhookId={id} />}
    </li>
  )
}
