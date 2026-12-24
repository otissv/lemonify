import { useQueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { ImageChoiceField } from '@/features/create-from/image-choice-field'
import { InputLayerField } from '@/features/create-from/input-layer-field'
import { NameField } from '@/features/create-from/name-field'
import { useCreateFrom } from '@/features/create-from/use-create-from'
import type { LoadedSource } from '@/features/create-from/use-create-from'
import {
  documentQuery,
  inputLayersQuery,
} from '@/features/documents/documents-queries'
import type { VisitedItem } from '@/features/documents/visit-trail'
import { ImageChoice, NEW_INPUT_LAYER } from '@/features/workflows/create-from'
import type { InputLayerChoice } from '@/features/workflows/create-from'
import { useAddNewWorkflow } from '@/features/workflows/use-new-workflow'
import { WorkflowNameSchema } from '@/features/workflows/workflow'
import { createWorkflowFromDocument } from '@/features/workflows/workflows-client'
import { freeWorkflowNameQuery } from '@/features/workflows/workflows-queries'

const CREATE_FAILED = 'The workflow could not be made.'

type Candidates = ReadonlyArray<{ id: string; name: string }>

interface WorkflowFromDocumentDialogProps {
  documentId: string
  /** A group or embedded document layer of the document to start from. */
  stepId?: string
}

/** The first pixel layer, or a new input layer when there is none. */
function firstChoice(candidates: Candidates | undefined): InputLayerChoice {
  return candidates?.[0]?.id ?? NEW_INPUT_LAYER
}

/** Makes a new workflow from a document, or from one of its groups or embedded document layers, asking which pixel layer each input image goes in and what to do with the other images. */
export function WorkflowFromDocumentDialog({
  documentId,
  stepId,
}: WorkflowFromDocumentDialogProps): React.JSX.Element {
  const client = useQueryClient()
  const add = useAddNewWorkflow()
  const [inputLayer, setInputLayer] = useState<InputLayerChoice | undefined>(
    undefined,
  )
  const [images, setImages] = useState<ImageChoice>(ImageChoice.Keep)
  const load = useCallback(async (): Promise<LoadedSource<Candidates>> => {
    const [document, candidates] = await Promise.all([
      client.fetchQuery(documentQuery(documentId)),
      client.fetchQuery(inputLayersQuery(documentId, stepId)),
    ])
    return {
      source: candidates,
      pipeline: document.pipeline,
      name: document.name,
      freeName: (like) => client.fetchQuery(freeWorkflowNameQuery(like)),
    }
  }, [client, documentId, stepId])
  const form = useCreateFrom(load, stepId, 'document')
  const { name, setProblem, submit } = form
  const chosen = inputLayer ?? firstChoice(form.source)

  const handleSubmit = useCallback((): void => {
    const parsed = WorkflowNameSchema.safeParse(name)
    if (!parsed.success) {
      setProblem(writtenIssueMessage(parsed.error, 'Enter a name.'))
      return
    }
    submit(async (): Promise<VisitedItem> => {
      const created = await createWorkflowFromDocument({
        documentId,
        ...(stepId === undefined ? {} : { stepId }),
        inputLayer: chosen,
        images,
        name: parsed.data,
      })
      add(created)
      return { kind: 'workflow', id: created.id }
    }, CREATE_FAILED)
  }, [add, chosen, documentId, images, name, setProblem, stepId, submit])

  return (
    <CreateFromShell
      title={`New workflow from ${form.noun}`}
      description="A copy of its steps on its canvas, which you can then run on many images."
      problem={form.problem}
      busy={form.busy}
      onOpenChange={form.handleOpenChange}
      onSubmit={handleSubmit}
    >
      <NameField value={name} disabled={form.busy} onChange={form.setName} />
      <InputLayerField
        candidates={form.source ?? []}
        value={chosen}
        disabled={form.busy}
        onChange={setInputLayer}
      />
      <ImageChoiceField
        value={images}
        disabled={form.busy}
        onChange={setImages}
      />
    </CreateFromShell>
  )
}
