import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import { createDocumentsFromImages } from '@/features/documents/documents-client'
import { documentLists } from '@/features/documents/documents-queries'
import { onlyItem } from '@/features/library/list-choice'
import type { ChosenImages } from '@/features/library/chosen-images'
import { imagesText } from '@/features/library/image-count'
import { useOpenAsDocument } from '@/features/library/use-open-as-document'
import { reconcilePipeline } from '@/features/pipeline/pipeline-sync'
import type { DeletedImages } from '@/features/sources/deleted-images'
import {
  deleteImagesOptions,
  imagesChanged,
  usageChanged,
} from '@/features/sources/images-queries'
import { startRunOptions } from '@/features/workflows/runs-queries'
import { workflowSummaryOf } from '@/features/workflows/workflow-view'
import { addWorkflowImages } from '@/features/workflows/workflows-client'
import {
  workflowLists,
  workflowQuery,
} from '@/features/workflows/workflows-queries'
import { errorMessage } from '@/lib/error-message'

const OPEN_FAILED = 'The image could not be opened as a document.'
const DELETE_FAILED = 'The images could not be deleted.'

type WorkflowRef = { id: string; name: string }
type DocumentRef = { id: string; name: string }

/** What the last action did, with the workflow it started a run of or the documents it made, to open them. */
export type LibraryNotice = {
  text: string
  run?: WorkflowRef
  documents?: ReadonlyArray<DocumentRef>
}

export interface LibraryActions {
  notice: LibraryNotice | undefined
  /** Why the last action failed, a line for each image it could not do. */
  problems: ReadonlyArray<string>
  /** One image: makes a document of it and opens it. Several: makes a document of each and links to them. */
  openAsDocuments: () => Promise<void>
  /** Throws when it cannot, for the dialog that asked to say why. */
  addToWorkflow: (workflow: WorkflowRef) => Promise<void>
  /** Throws when it cannot, for the dialog that asked to say why. */
  runWorkflowOn: (workflow: WorkflowRef) => Promise<void>
  deleteSelected: () => Promise<void>
}

function documentsText(count: number): string {
  return count === 1 ? '1 new document' : `${count} new documents`
}

function refusalLines({ refused, refusals }: DeletedImages): string[] {
  const lines: string[] = []
  for (const { id, fileName, reason } of refusals) {
    lines.push(`${fileName ?? id} was not deleted: ${reason}`)
  }
  const more = refused - refusals.length
  if (more > 0) lines.push(`${imagesText(more)} more were not deleted.`)
  return lines
}

/**
 * What the library page can do with the selected images, on whichever page
 * they are, each through one request: open them as documents, add them to a
 * workflow's input images, run a workflow on them, or delete them.
 */
export function useLibraryActions(chosen: ChosenImages): LibraryActions {
  const client = useQueryClient()
  const run = useMutation(startRunOptions(client))
  const remove = useMutation(deleteImagesOptions(client))
  const open = useOpenAsDocument()
  const [notice, setNotice] = useState<LibraryNotice | undefined>(undefined)
  const [problems, setProblems] = useState<ReadonlyArray<string>>([])
  const { count, selection } = chosen

  function start(): void {
    setNotice(undefined)
    setProblems([])
  }

  /** When all of them were chosen and it is refused, they may not be those on screen any more. */
  async function forChosen<T>(request: Promise<T>): Promise<T> {
    try {
      return await request
    } catch (error) {
      if ('all' in selection) void imagesChanged(client)
      throw error
    }
  }

  async function openAsDocuments(): Promise<void> {
    start()
    const only = onlyItem(chosen)
    try {
      if (only !== undefined) {
        await open(only.id)
        return
      }
      const made = await forChosen(createDocumentsFromImages(selection))
      for (const document of made) documentLists.add(client, document)
      void usageChanged(client)
      setNotice({
        text: `Made ${documentsText(made.length)}.`,
        documents: made,
      })
    } catch (caught) {
      setProblems([errorMessage(caught, OPEN_FAILED)])
    }
  }

  async function addToWorkflow(workflow: WorkflowRef): Promise<void> {
    start()
    const latest = await client.fetchQuery(workflowQuery(workflow.id))
    const saved = await forChosen(
      addWorkflowImages(latest.id, latest.revision, selection),
    )
    const added = saved.inputs.length - latest.inputs.length
    if (added === 0) {
      setNotice({ text: `${latest.name} has these images already.` })
      return
    }
    workflowLists.put(client, workflowSummaryOf(saved))
    void reconcilePipeline(saved.id, saved)
    void usageChanged(client)
    setNotice({ text: `Added ${imagesText(added)} to ${latest.name}.` })
  }

  async function runWorkflowOn(workflow: WorkflowRef): Promise<void> {
    start()
    const started = await forChosen(
      run.mutateAsync({ workflowId: workflow.id, images: selection }),
    )
    setNotice({
      text: `Started a run of ${workflow.name} on ${imagesText(started.sourceIds.length)}.`,
      run: workflow,
    })
  }

  async function deleteSelected(): Promise<void> {
    start()
    setNotice({ text: `Deleting ${imagesText(count)}…` })
    try {
      setProblems(refusalLines(await remove.mutateAsync(selection)))
    } catch (caught) {
      setProblems([errorMessage(caught, DELETE_FAILED)])
    }
    setNotice(undefined)
  }

  return {
    notice,
    problems,
    openAsDocuments,
    addToWorkflow,
    runWorkflowOn,
    deleteSelected,
  }
}
