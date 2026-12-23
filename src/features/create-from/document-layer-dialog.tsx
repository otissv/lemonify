import { useCallback } from 'react'

import { ChoiceField } from '@/features/create-from/choice-field'
import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { addUsedLayer } from '@/features/create-from/add-used-layer'
import { useDocumentChoices } from '@/features/create-from/use-document-choices'
import { ListPager } from '@/features/lists/list-pager'
import { ListSearch } from '@/features/lists/list-search'
import { createDocumentLayerStep } from '@/features/pipeline/layer-kinds'
import { useUiStore } from '@/store/ui-store'

interface UsedLayerDialogProps {
  /** The document or workflow the layer goes in. */
  itemId: string
  /** The step it goes after; the end when none. */
  afterStepId?: string
}

/** Adds a layer that draws another of the User's documents as it is now, and as it changes. */
export function DocumentLayerDialog({
  itemId,
  afterStepId,
}: UsedLayerDialogProps): React.JSX.Element {
  const setCreateFrom = useUiStore((state) => state.setCreateFrom)
  const documents = useDocumentChoices(itemId)
  const { chosen } = documents

  const handleOpenChange = useCallback(
    (open: boolean): void => {
      if (!open) setCreateFrom(undefined)
    },
    [setCreateFrom],
  )

  const handleSubmit = useCallback((): void => {
    if (chosen === undefined) return
    const used = {
      kind: 'document',
      id: chosen.value,
      name: chosen.label,
    } as const
    addUsedLayer(itemId, createDocumentLayerStep(used.id), used, afterStepId)
    setCreateFrom(undefined)
  }, [afterStepId, chosen, itemId, setCreateFrom])

  return (
    <CreateFromShell
      title="Add document layer"
      description="Adds a layer that draws the document at its own canvas size. It changes when the document does."
      submitLabel="Add"
      problem={documents.problem}
      busy={documents.loading || chosen === undefined}
      onOpenChange={handleOpenChange}
      onSubmit={handleSubmit}
    >
      <ListSearch
        label="Search documents"
        value={documents.search}
        onSearch={documents.setSearch}
      />
      <ChoiceField
        label="Document"
        value={chosen?.value ?? ''}
        choices={documents.choices}
        disabled={documents.loading}
        onChange={documents.choose}
      />
      <ListPager
        label="Pages of documents"
        page={documents.page}
        onGoTo={documents.goTo}
      />
    </CreateFromShell>
  )
}

export type { UsedLayerDialogProps }
