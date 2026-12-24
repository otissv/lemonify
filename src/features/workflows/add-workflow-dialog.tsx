import { RiAddLine } from '@remixicon/react'
import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { useId, useLayoutEffect, useRef, useState } from 'react'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { createWorkflowOptions } from '@/features/workflows/new-workflow-mutations'
import { WorkflowNameSchema } from '@/features/workflows/workflow'
import { freeWorkflowNameQuery } from '@/features/workflows/workflows-queries'
import { errorMessage } from '@/lib/error-message'

const CREATE_FAILED = 'The workflow could not be created.'

interface AddWorkflowDialogProps {
  /** What opens the dialog; a plain "Add workflow" button when none is given. */
  trigger?: React.ReactNode
}

/** Asks for a name, creates the workflow on the server and opens it. */
export function AddWorkflowDialog({
  trigger,
}: AddWorkflowDialogProps): React.JSX.Element {
  const client = useQueryClient()
  const navigate = useNavigate()
  const { mutateAsync: create } = useMutation(createWorkflowOptions(client))
  const [open, setOpen] = useState(false)
  const [name, setName] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const inputRef = useRef<HTMLInputElement>(null)
  const inputId = useId()
  const problemId = useId()

  // Selected as it is shown, so what the person types next replaces it.
  useLayoutEffect(() => {
    const input = inputRef.current
    if (input === null || suggestion === '') return
    if (input.value === suggestion && document.activeElement === input)
      input.select()
  }, [suggestion])

  async function handleOpenChange(next: boolean): Promise<void> {
    setOpen(next)
    if (!next) return
    setProblem(null)
    setName('')
    setSuggestion('')
    // Without a suggestion the person types a name.
    const suggested = await client
      .fetchQuery(freeWorkflowNameQuery())
      .catch(() => '')
    // The name is filled in only if nothing was typed while it was looked up.
    setName((typed) => (typed === '' ? suggested : typed))
    setSuggestion(suggested)
  }

  function handleNameChange(event: React.ChangeEvent<HTMLInputElement>): void {
    setName(event.target.value)
    setProblem(null)
  }

  async function handleSubmit(
    event: React.FormEvent<HTMLFormElement>,
  ): Promise<void> {
    event.preventDefault()
    const parsed = WorkflowNameSchema.safeParse(name)
    if (!parsed.success) {
      setProblem(writtenIssueMessage(parsed.error, 'Enter a name.'))
      return
    }
    setBusy(true)
    try {
      const created = await create({ name: parsed.data })
      setOpen(false)
      await navigate({
        to: '/workflows/$id',
        params: { id: created.id },
      })
    } catch (caught) {
      setProblem(errorMessage(caught, CREATE_FAILED))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog open={open} onOpenChange={(next) => void handleOpenChange(next)}>
      <DialogTrigger asChild>
        {trigger ?? (
          <Button size="sm">
            <RiAddLine aria-hidden="true" />
            Add workflow
          </Button>
        )}
      </DialogTrigger>
      <DialogContent className="sm:max-w-md">
        <form
          onSubmit={(event) => void handleSubmit(event)}
          noValidate
          className="flex flex-col gap-4"
        >
          <DialogHeader>
            <DialogTitle>Add workflow</DialogTitle>
            <DialogDescription>Give the new workflow a name.</DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-2">
            <Label htmlFor={inputId}>Name</Label>
            <Input
              ref={inputRef}
              id={inputId}
              value={name}
              onChange={handleNameChange}
              autoComplete="off"
              aria-invalid={problem !== null}
              aria-describedby={problem ? problemId : undefined}
            />
            {problem && (
              <p id={problemId} className="text-body-md text-destructive">
                {problem}
              </p>
            )}
          </div>
          <DialogFooter>
            <DialogClose asChild>
              <Button type="button" variant="secondary" size="sm">
                Cancel
              </Button>
            </DialogClose>
            <Button type="submit" size="sm" disabled={busy}>
              Create
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
