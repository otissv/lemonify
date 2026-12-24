import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import { Checkbox } from '@/components/ui/checkbox'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { EVENT_LABELS } from '@/features/webhooks/describe-webhook'
import {
  MAX_WEBHOOK_URL_LENGTH,
  WebhookEvent,
} from '@/features/webhooks/webhook'
import type { NewWebhook } from '@/features/webhooks/webhook'

interface EventChoiceProps {
  event: WebhookEvent
  chosen: ReadonlyArray<WebhookEvent>
  onChange: (chosen: WebhookEvent[]) => void
}

function EventChoice({
  event,
  chosen,
  onChange,
}: EventChoiceProps): React.JSX.Element {
  const id = useId()
  const handleChange = useCallback(
    (checked: boolean | 'indeterminate'): void => {
      const others = chosen.filter((each) => each !== event)
      onChange(checked === true ? [...others, event] : others)
    },
    [chosen, event, onChange],
  )
  return (
    <div className="flex items-center gap-3">
      <Checkbox
        id={id}
        checked={chosen.includes(event)}
        onCheckedChange={handleChange}
      />
      <Label htmlFor={id}>{EVENT_LABELS[event]}</Label>
    </div>
  )
}

interface NewWebhookFormProps {
  pending: boolean
  /** Why the last one was refused, if it was. */
  problem: string | undefined
  onCreate: (asked: NewWebhook) => void
}

/** Asks for a new webhook's address and what it is told. */
export function NewWebhookForm({
  pending,
  problem,
  onCreate,
}: NewWebhookFormProps): React.JSX.Element {
  const urlId = useId()
  const problemId = useId()
  const [url, setUrl] = useState('')
  const [events, setEvents] = useState<WebhookEvent[]>(
    Object.values(WebhookEvent),
  )

  const handleUrl = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      setUrl(event.target.value)
    },
    [],
  )
  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      onCreate({ url, events })
    },
    [events, onCreate, url],
  )

  return (
    <form
      aria-label="New webhook"
      className="flex flex-col gap-3"
      onSubmit={handleSubmit}
    >
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={urlId}>Address</Label>
        <Input
          id={urlId}
          type="url"
          value={url}
          maxLength={MAX_WEBHOOK_URL_LENGTH}
          placeholder="https://"
          autoComplete="off"
          required
          aria-describedby={problem === undefined ? undefined : problemId}
          onChange={handleUrl}
        />
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="text-body-md mb-2 font-medium">Tell it when</legend>
        {Object.values(WebhookEvent).map((event) => (
          <EventChoice
            key={event}
            event={event}
            chosen={events}
            onChange={setEvents}
          />
        ))}
      </fieldset>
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
        Make webhook
      </Button>
    </form>
  )
}
