import { useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { useCallback, useState } from 'react'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import { CreateFromShell } from '@/features/create-from/create-from-shell'
import { NameField } from '@/features/create-from/name-field'
import { SizeFields } from '@/features/create-from/size-fields'
import { useCreateFrom } from '@/features/create-from/use-create-from'
import type { LoadedSource } from '@/features/create-from/use-create-from'
import { MAX_DOCUMENT_NAME_LENGTH } from '@/features/documents/document'
import { createDocumentFromWorkflow } from '@/features/documents/documents-client'
import { documentsNamedLikeQuery } from '@/features/documents/documents-queries'
import { useAddNewDocument } from '@/features/documents/use-new-document'
import type { VisitedItem } from '@/features/documents/visit-trail'
import { pictureSizeSchema } from '@/features/pipeline/canvas'
import type { PictureSize } from '@/features/pipeline/canvas'
import { shownInputImage } from '@/features/workflows/create-from'
import { CanvasSize } from '@/features/workflows/workflow'
import { workflowQuery } from '@/features/workflows/workflows-queries'
import type { WorkflowView } from '@/features/workflows/workflow-view'
import { uniqueName } from '@/lib/unique-name'

const CREATE_FAILED = 'The document could not be made.'
const DEFAULT_SIZE: PictureSize = { width: 1920, height: 1080 }

interface DocumentFromWorkflowDialogProps {
  workflowId: string
  /** A group or embedded document layer of the workflow to start from. */
  stepId?: string
  /** The image for the input layer, or null for none; the workflow's own input image when left out. */
  inputImage?: string | null
}

/** Whether the workflow leaves the new document's size to the person: it takes each input image's size and shows none. */
function needsSize(
  workflow: WorkflowView | undefined,
  inputImage: string | null | undefined,
): boolean {
  if (workflow === undefined) return false
  if (workflow.canvasSize !== CanvasSize.MatchInput) return false
  const shown =
    inputImage === undefined ? shownInputImage(workflow) : inputImage
  return shown === undefined || shown === null
}

/** `name`, or one like it that no document has, as far as those whose names hold it tell. */
async function freeDocumentName(
  client: QueryClient,
  name: string,
): Promise<string> {
  const page = await client.fetchQuery(documentsNamedLikeQuery(name))
  return uniqueName(name, page.items, MAX_DOCUMENT_NAME_LENGTH)
}

/** Makes a new document from a workflow, with the workflow's input image in its first pixel layer. */
export function DocumentFromWorkflowDialog({
  workflowId,
  stepId,
  inputImage,
}: DocumentFromWorkflowDialogProps): React.JSX.Element {
  const client = useQueryClient()
  const add = useAddNewDocument()
  const [size, setSize] = useState<PictureSize>(DEFAULT_SIZE)
  const load = useCallback(async (): Promise<LoadedSource<WorkflowView>> => {
    const workflow = await client.fetchQuery(workflowQuery(workflowId))
    return {
      source: workflow,
      pipeline: workflow.pipeline,
      name: workflow.name,
      freeName: (like) => freeDocumentName(client, like),
    }
  }, [client, workflowId])
  const form = useCreateFrom(load, stepId, 'workflow')
  const { name, setProblem, submit, source } = form
  const asksSize = needsSize(source, inputImage)

  const handleSubmit = useCallback((): void => {
    const trimmed = name.trim()
    if (trimmed === '') {
      setProblem('Enter a name.')
      return
    }
    const checked = pictureSizeSchema.safeParse(size)
    if (asksSize && !checked.success) {
      setProblem(writtenIssueMessage(checked.error, 'Enter a size.'))
      return
    }
    submit(async (): Promise<VisitedItem> => {
      const created = await createDocumentFromWorkflow({
        workflowId,
        ...(stepId === undefined ? {} : { stepId }),
        ...(inputImage === undefined ? {} : { inputImage }),
        ...(asksSize ? { size } : {}),
        name: trimmed,
      })
      add(created)
      return { kind: 'document', id: created.id }
    }, CREATE_FAILED)
  }, [
    add,
    asksSize,
    inputImage,
    name,
    setProblem,
    size,
    stepId,
    submit,
    workflowId,
  ])

  return (
    <CreateFromShell
      title={`New document from ${form.noun}`}
      description="A copy of its steps, with its input image in the first pixel layer, to edit on its own."
      problem={form.problem}
      busy={form.busy}
      onOpenChange={form.handleOpenChange}
      onSubmit={handleSubmit}
    >
      <NameField value={name} disabled={form.busy} onChange={form.setName} />
      {asksSize && (
        <SizeFields size={size} disabled={form.busy} onChange={setSize} />
      )}
    </CreateFromShell>
  )
}
