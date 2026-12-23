import { useCallback, useState } from 'react'

import { addUsedLayer } from '@/features/create-from/add-used-layer'
import { ChoiceField } from '@/features/create-from/choice-field'
import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { ItemChooser } from '@/features/create-from/item-chooser'
import type { UsedLayerDialogProps } from '@/features/create-from/document-layer-dialog'
import {
  NO_IMAGE,
  useImageChoices,
} from '@/features/create-from/use-image-choices'
import { useWorkflowChoices } from '@/features/create-from/use-workflow-choices'
import { createWorkflowLayerStep } from '@/features/pipeline/layer-kinds'
import { useUiStore } from '@/store/ui-store'

/** Adds a layer that draws one of the User's workflows on an image, as the workflow is now, and as it changes. */
export function WorkflowLayerDialog({
  itemId,
  afterStepId,
}: UsedLayerDialogProps): React.JSX.Element {
  const setCreateFrom = useUiStore((state) => state.setCreateFrom)
  const workflows = useWorkflowChoices(itemId)
  const images = useImageChoices()
  const [sourceId, setSourceId] = useState(NO_IMAGE)
  const { chosen } = workflows

  const handleOpenChange = useCallback(
    (open: boolean): void => {
      if (!open) setCreateFrom(undefined)
    },
    [setCreateFrom],
  )

  const handleSubmit = useCallback((): void => {
    if (chosen === undefined) return
    const step = createWorkflowLayerStep(
      chosen.value,
      sourceId === NO_IMAGE ? undefined : sourceId,
    )
    const used = {
      kind: 'workflow',
      id: chosen.value,
      name: chosen.label,
    } as const
    addUsedLayer(itemId, step, used, afterStepId)
    setCreateFrom(undefined)
  }, [afterStepId, chosen, itemId, setCreateFrom, sourceId])

  return (
    <CreateFromShell
      title="Add workflow layer"
      description="Adds a layer that draws the workflow on the image you choose, at the size its canvas gives. It changes when the workflow does."
      submitLabel="Add"
      problem={workflows.problem}
      busy={workflows.loading || chosen === undefined}
      onOpenChange={handleOpenChange}
      onSubmit={handleSubmit}
    >
      <ItemChooser label="Workflow" plural="workflows" items={workflows} />
      <ChoiceField
        label="Image for its input layer"
        value={sourceId}
        choices={images}
        disabled={false}
        onChange={setSourceId}
      />
    </CreateFromShell>
  )
}
