import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ShownOnce } from '@/components/ui/shown-once'
import { DEVELOPERS_PATH } from '@/features/api-docs/developers-path'
import { NewWebhookForm } from '@/features/webhooks/new-webhook-form'
import { WebhookList } from '@/features/webhooks/webhook-list'
import { createWebhookOptions } from '@/features/webhooks/webhooks-queries'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const CREATE_FAILED = 'The webhook could not be made.'

function preventClose(event: Event): void {
  event.preventDefault()
}

/** Making webhooks and looking after them. A secret that was just made stays until the person is done with it, and is gone with the dialog. */
function WebhooksContent(): React.JSX.Element {
  const create = useMutation(createWebhookOptions(useQueryClient()))
  const { data: made, mutate, reset } = create
  const isShowingSecret = made !== undefined
  const handleCreate = useCallback(
    (asked: Parameters<typeof mutate>[0]): void => {
      mutate(asked)
    },
    [mutate],
  )

  return (
    <DialogContent
      className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg"
      onInteractOutside={isShowingSecret ? preventClose : undefined}
      onEscapeKeyDown={isShowingSecret ? preventClose : undefined}
    >
      <DialogHeader>
        <DialogTitle>Webhooks</DialogTitle>
        <DialogDescription>
          An app of yours is sent a signed message when something ends.{' '}
          <a
            className="underline underline-offset-2 hover:text-foreground focus-visible:outline-2"
            href={DEVELOPERS_PATH}
            target="_blank"
            rel="noreferrer noopener"
          >
            What is sent and how to check it
          </a>
        </DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-1">
        {isShowingSecret ? (
          <ShownOnce
            title="Your new webhook"
            label="What its messages are signed with"
            value={made.secret}
            onDone={reset}
          />
        ) : (
          <NewWebhookForm
            pending={create.isPending}
            problem={
              create.isError
                ? errorMessage(create.error, CREATE_FAILED)
                : undefined
            }
            onCreate={handleCreate}
          />
        )}
        <WebhookList />
      </div>
    </DialogContent>
  )
}

/** Account > Webhooks: where the person's apps are told that a job or run ended. */
export function WebhooksDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.webhooksOpen)
  const setOpen = useUiStore((state) => state.setWebhooksOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {open && <WebhooksContent />}
    </Dialog>
  )
}
