import { useState } from 'react'

import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { ItemChooser } from '@/features/create-from/item-chooser'
import { useWorkflowChoices } from '@/features/create-from/use-workflow-choices'
import { errorMessage } from '@/lib/error-message'

const CHOICE_FAILED = 'That could not be done.'

type WorkflowChoice = { id: string; name: string }

interface WorkflowChoiceDialogProps {
  title: string
  description: string
  submitLabel: string
  onOpenChange: (open: boolean) => void
  /** Does what the dialog is for with the chosen workflow; the dialog stays open with the reason when it throws. */
  onChoose: (workflow: WorkflowChoice) => Promise<void>
}

/** Asks for one of the User's workflows to do something with. */
export function WorkflowChoiceDialog({
  title,
  description,
  submitLabel,
  onOpenChange,
  onChoose,
}: WorkflowChoiceDialogProps): React.JSX.Element {
  const workflows = useWorkflowChoices()
  const [problem, setProblem] = useState<string | undefined>(undefined)
  const [busy, setBusy] = useState(false)
  const { chosen } = workflows

  async function handleSubmit(): Promise<void> {
    if (chosen === undefined) return
    setBusy(true)
    setProblem(undefined)
    try {
      await onChoose({ id: chosen.value, name: chosen.label })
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
      problem={problem ?? workflows.problem}
      busy={busy || workflows.loading || chosen === undefined}
      onOpenChange={onOpenChange}
      onSubmit={() => void handleSubmit()}
    >
      <ItemChooser
        label="Workflow"
        plural="workflows"
        items={workflows}
        disabled={busy}
      />
    </CreateFromShell>
  )
}
