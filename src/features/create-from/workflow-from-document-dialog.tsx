import { useCallback, useState } from 'react'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { ImageChoiceField } from '@/features/create-from/image-choice-field'
import { InputLayerField } from '@/features/create-from/input-layer-field'
import { NameField } from '@/features/create-from/name-field'
import { useCreateFrom } from '@/features/create-from/use-create-from'
import type {
  Created,
  LoadedSource,
} from '@/features/create-from/use-create-from'
import { getDocument } from '@/features/documents/document-functions'
import { ImageChoice, NEW_INPUT_LAYER } from '@/features/workflows/create-from'
import type { InputLayerChoice } from '@/features/workflows/create-from'
import {
  createWorkflowFromDocumentFn,
  inputLayerCandidatesFn,
} from '@/features/workflows/create-from-functions'
import {
  MAX_WORKFLOW_NAME_LENGTH,
  WorkflowNameSchema,
} from '@/features/workflows/workflow'
import { listWorkflows } from '@/features/workflows/workflow-functions'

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
  const [inputLayer, setInputLayer] = useState<InputLayerChoice | undefined>(
    undefined,
  )
  const [images, setImages] = useState<ImageChoice>(ImageChoice.Keep)
  const load = useCallback(async (): Promise<LoadedSource<Candidates>> => {
    const scope = stepId === undefined ? { documentId } : { documentId, stepId }
    const [document, workflows, candidates] = await Promise.all([
      getDocument({ data: { id: documentId } }),
      listWorkflows(),
      inputLayerCandidatesFn({ data: scope }),
    ])
    return {
      source: candidates,
      pipeline: document.pipeline,
      name: document.name,
      taken: workflows,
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
    submit(async (): Promise<Created> => {
      const created = await createWorkflowFromDocumentFn({
        data: {
          documentId,
          ...(stepId === undefined ? {} : { stepId }),
          inputLayer: chosen,
          images,
          name: parsed.data,
        },
      })
      return { to: '/workflows/$id', id: created.id }
    }, CREATE_FAILED)
  }, [chosen, documentId, images, name, setProblem, stepId, submit])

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
