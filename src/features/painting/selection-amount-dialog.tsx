import { useCallback, useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { editSelection } from '@/features/painting/painting-actions'
import { amountEdit } from '@/features/painting/selection-amount'
import type { SelectionAmountOp } from '@/features/painting/selection-amount'
import { useUiStore } from '@/store/ui-store'

const WORDING: Readonly<
  Record<SelectionAmountOp, { title: string; field: string; about: string }>
> = {
  feather: {
    title: 'Feather',
    field: 'Feather over (pixels)',
    about:
      'Softens the edge of the selection over about this many layer pixels.',
  },
  grow: {
    title: 'Grow',
    field: 'Grow by (pixels)',
    about: 'Moves the edge of the selection out by this many layer pixels.',
  },
  shrink: {
    title: 'Shrink',
    field: 'Shrink by (pixels)',
    about: 'Moves the edge of the selection in by this many layer pixels.',
  },
}

const DEFAULT_AMOUNT = '2'

/** Asks how much to feather, grow or shrink the selection by (decision 38 of the painting to-do), from the Select menu, and edits it as the core makes the edit. */
export function SelectionAmountDialog(): React.JSX.Element | null {
  const request = useUiStore((state) => state.selectionAmount)
  const setRequest = useUiStore((state) => state.setSelectionAmount)
  const [amount, setAmount] = useState(DEFAULT_AMOUNT)
  const [problem, setProblem] = useState('')
  const fieldId = useId()

  const handleOpenChange = useCallback(
    (open: boolean): void => {
      if (open) return
      setRequest(undefined)
      setProblem('')
    },
    [setRequest],
  )

  const handleSubmit = useCallback(
    (event: React.FormEvent<HTMLFormElement>): void => {
      event.preventDefault()
      if (request === undefined) return
      const refused = editSelection(
        request.documentId,
        request.stepId,
        amountEdit(request.op, Number(amount)),
      )
      setProblem(refused)
      if (refused === '') setRequest(undefined)
    },
    [request, amount, setRequest],
  )

  const handleAmountChange = useCallback(
    (event: React.ChangeEvent<HTMLInputElement>): void => {
      setAmount(event.target.value)
    },
    [],
  )

  if (request === undefined) return null
  const wording = WORDING[request.op]
  return (
    <Dialog open onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>{wording.title} selection</DialogTitle>
          <DialogDescription>{wording.about}</DialogDescription>
        </DialogHeader>
        <form className="flex flex-col gap-4" onSubmit={handleSubmit}>
          <div className="flex flex-col gap-2">
            <Label htmlFor={fieldId}>{wording.field}</Label>
            <Input
              id={fieldId}
              type="number"
              inputMode="decimal"
              min={request.op === 'feather' ? 0.1 : 1}
              step={request.op === 'feather' ? 0.1 : 1}
              value={amount}
              onChange={handleAmountChange}
              aria-invalid={problem === '' ? undefined : true}
              autoFocus
            />
            {problem === '' ? null : (
              <p role="alert" className="text-destructive text-sm">
                {problem}
              </p>
            )}
          </div>
          <Button type="submit">{wording.title}</Button>
        </form>
      </DialogContent>
    </Dialog>
  )
}
