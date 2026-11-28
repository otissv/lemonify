import { useState } from 'react'

import { ChoiceField } from '@/features/create-from/choice-field'
import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { errorMessage } from '@/lib/error-message'

const CHOICE_FAILED = 'That could not be done.'

type WorkflowChoice = { id: string; name: string }

interface WorkflowChoiceDialogProps {
  title: string
  description: string
  submitLabel: string
  /** The workflows that can be chosen; with none, `emptyText` says why and the dialog cannot be sent. */
  workflows: ReadonlyArray<WorkflowChoice>
  emptyText: string
  onOpenChange: (open: boolean) => void
  /** Does what the dialog is for with the chosen workflow; the dialog stays open with the reason when it throws. */
  onChoose: (workflow: WorkflowChoice) => Promise<void>
}

/** Asks for one of the User's workflows to do something with. */
export function WorkflowChoiceDialog({
  title,
  description,
  submitLabel,
  workflows,
  emptyText,
  onOpenChange,
  onChoose,
}: WorkflowChoiceDialogProps): React.JSX.Element {
  const [chosenId, setChosenId] = useState(workflows[0]?.id ?? '')
  const [problem, setProblem] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const chosen = workflows.find((workflow) => workflow.id === chosenId)

  async function handleSubmit(): Promise<void> {
    if (chosen === undefined) return
    setBusy(true)
    setProblem(undefined)
    try {
      await onChoose(chosen)
    } catch (caught) {
      setProblem(errorMessage(caught, CHOICE_FAILED))
    } finally {
      setBusy(false)
    }
  }

  return (
    <CreateFromShell
      title={title}
      description={description}
      submitLabel={submitLabel}
      problem={problem}
      busy={busy || chosen === undefined}
      onOpenChange={onOpenChange}
      onSubmit={() => void handleSubmit()}
    >
      {workflows.length === 0 ? (
        <p className="text-body-md text-muted-foreground">{emptyText}</p>
      ) : (
        <ChoiceField
          label="Workflow"
          value={chosenId}
          choices={workflows.map(({ id, name }) => ({
            value: id,
            label: name,
          }))}
          disabled={busy}
          onChange={setChosenId}
        />
      )}
    </CreateFromShell>
  )
}
