import { useRouter } from '@tanstack/react-router'
import { useCallback, useState } from 'react'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { ImageChoiceField } from '@/features/create-from/image-choice-field'
import { InputLayerField } from '@/features/create-from/input-layer-field'
import { NameField } from '@/features/create-from/name-field'
import { useCreateFrom } from '@/features/create-from/use-create-from'
import type { LoadedSource } from '@/features/create-from/use-create-from'
import {
  getDocument,
  listInputLayers,
} from '@/features/documents/documents-client'
import type { VisitedItem } from '@/features/documents/visit-trail'
import { ImageChoice, NEW_INPUT_LAYER } from '@/features/workflows/create-from'
import type { InputLayerChoice } from '@/features/workflows/create-from'
import {
  MAX_WORKFLOW_NAME_LENGTH,
  WorkflowNameSchema,
} from '@/features/workflows/workflow'
import { listWorkflows } from '@/features/workflows/workflow-functions'
import { createWorkflowFromDocument } from '@/features/workflows/workflows-client'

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
  const router = useRouter()
  const [inputLayer, setInputLayer] = useState<InputLayerChoice | undefined>(
    undefined,
  )
  const [images, setImages] = useState<ImageChoice>(ImageChoice.Keep)
  const load = useCallback(async (): Promise<LoadedSource<Candidates>> => {
    const [document, candidates] = await Promise.all([
      getDocument(documentId),
      listInputLayers(documentId, stepId),
    ])
    return {
      source: candidates,
      pipeline: document.pipeline,
      name: document.name,
      taken: () => listWorkflows(),
    }
  }, [documentId, stepId])
  const form = useCreateFrom(load, stepId, 'document', MAX_WORKFLOW_NAME_LENGTH)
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
      await router.invalidate()
      return { kind: 'workflow', id: created.id }
    }, CREATE_FAILED)
  }, [chosen, documentId, images, name, router, setProblem, stepId, submit])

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
