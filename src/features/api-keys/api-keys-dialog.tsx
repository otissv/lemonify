import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useCallback } from 'react'

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { DEVELOPERS_PATH } from '@/features/api-docs/developers-path'
import { ApiKeyList } from '@/features/api-keys/api-key-list'
import { createApiKeyOptions } from '@/features/api-keys/api-keys-queries'
import { MadeApiKeyPanel } from '@/features/api-keys/made-api-key'
import { NewApiKeyForm } from '@/features/api-keys/new-api-key-form'
import { errorMessage } from '@/lib/error-message'
import { useUiStore } from '@/store/ui-store'

const CREATE_FAILED = 'The key could not be made.'

function preventClose(event: Event): void {
  event.preventDefault()
}

/** Making keys and cancelling them. A key that was just made stays until the person is done with it, and is gone with the dialog. */
function ApiKeysContent(): React.JSX.Element {
  const create = useMutation(createApiKeyOptions(useQueryClient()))
  const { data: made, mutate, reset } = create
  const isShowingKey = made !== undefined
  const handleCreate = useCallback(
    (asked: Parameters<typeof mutate>[0]): void => {
      mutate(asked)
    },
    [mutate],
  )

  return (
    <DialogContent
      className="flex max-h-[85vh] flex-col gap-4 sm:max-w-lg"
      onInteractOutside={isShowingKey ? preventClose : undefined}
      onEscapeKeyDown={isShowingKey ? preventClose : undefined}
    >
      <DialogHeader>
        <DialogTitle>API keys</DialogTitle>
        <DialogDescription>
          An app or script signs in as you with a key.{' '}
          <a
            className="underline underline-offset-2 hover:text-foreground focus-visible:outline-2"
            href={DEVELOPERS_PATH}
            target="_blank"
            rel="noreferrer noopener"
          >
            How to use the API
          </a>
        </DialogDescription>
      </DialogHeader>
      <div className="flex min-h-0 flex-1 flex-col gap-6 overflow-y-auto p-1">
        {isShowingKey ? (
          <MadeApiKeyPanel name={made.name} token={made.token} onDone={reset} />
        ) : (
          <NewApiKeyForm
            pending={create.isPending}
            problem={
              create.isError
                ? errorMessage(create.error, CREATE_FAILED)
                : undefined
            }
            onCreate={handleCreate}
          />
        )}
        <ApiKeyList />
      </div>
    </DialogContent>
  )
}

/** Account > API keys: the keys other apps and scripts use the API with (decision 22 of the API design). */
export function ApiKeysDialog(): React.JSX.Element {
  const open = useUiStore((state) => state.apiKeysOpen)
  const setOpen = useUiStore((state) => state.setApiKeysOpen)
  return (
    <Dialog open={open} onOpenChange={setOpen}>
      {open && <ApiKeysContent />}
    </Dialog>
  )
}
