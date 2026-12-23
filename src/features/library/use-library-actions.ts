import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import { createDocument } from '@/features/documents/documents-client'
import { useAddNewDocument } from '@/features/documents/use-new-document'
import { useOpenAsDocument } from '@/features/library/use-open-as-document'
import { reconcilePipeline } from '@/features/pipeline/pipeline-sync'
import { addInputsChange } from '@/features/workflows/workflow-edit'
import { startRunOptions } from '@/features/workflows/runs-queries'
import { workflowSummaryOf } from '@/features/workflows/workflow-view'
import {
  changeWorkflow,
  getWorkflow,
} from '@/features/workflows/workflows-client'
import { workflowLists } from '@/features/workflows/workflows-queries'
import { errorMessage } from '@/lib/error-message'
import { useLibraryStore } from '@/store/library-store'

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

/** "1 image", "3 images". */
export function imagesText(count: number): string {
  return count === 1 ? '1 image' : `${count} images`
}

function documentsText(count: number): string {
  return count === 1 ? '1 new document' : `${count} new documents`
}

function idsOf(sources: ReadonlyArray<SourceSummary>): string[] {
  const ids: string[] = []
  for (const { id } of sources) ids.push(id)
  return ids
}

function refusalLines(
  sources: ReadonlyArray<SourceSummary>,
  refused: ReadonlyArray<{ id: string; reason: string }>,
): string[] {
  const lines: string[] = []
  for (const { id, reason } of refused) {
    const name = sources.find((source) => source.id === id)?.fileName ?? id
    lines.push(`${name} was not deleted: ${reason}`)
  }
  return lines
}

/**
 * What the library page can do with the selected images, each through the
 * same requests as everywhere else: open one as a document, add them
 * to a workflow's input images, run a workflow on them, or delete them.
 * `onChanged` is told when what uses the images may have changed.
 */
export function useLibraryActions(
  selected: ReadonlyArray<SourceSummary>,
  onChanged: () => void,
): LibraryActions {
  const client = useQueryClient()
  const run = useMutation(startRunOptions(client))
  const open = useOpenAsDocument()
  const addNew = useAddNewDocument()
  const removeMany = useLibraryStore((state) => state.removeMany)
  const [notice, setNotice] = useState<LibraryNotice | undefined>(undefined)
  const [problems, setProblems] = useState<ReadonlyArray<string>>([])
  const ids = idsOf(selected)

  function start(): void {
    setNotice(undefined)
    setProblems([])
  }

  async function openAsDocuments(): Promise<void> {
    const [only] = selected
    if (only === undefined) return
    start()
    if (selected.length === 1) {
      try {
        await open(only.id)
      } catch (caught) {
        setProblems([errorMessage(caught, OPEN_FAILED)])
      }
      return
    }
    const made: DocumentRef[] = []
    const failed: string[] = []
    for (const source of selected) {
      try {
        const document = await createDocument({ sourceId: source.id })
        addNew(document)
        made.push({ id: document.id, name: document.name })
      } catch (caught) {
        failed.push(
          `${source.fileName} was not opened: ${errorMessage(caught, OPEN_FAILED)}`,
        )
      }
    }
    if (made.length > 0) {
      onChanged()
      setNotice({
        text: `Made ${documentsText(made.length)}.`,
        documents: made,
      })
    }
    setProblems(failed)
  }

  async function addToWorkflow(workflow: WorkflowRef): Promise<void> {
    start()
    const latest = await getWorkflow(workflow.id)
    const change = addInputsChange(latest, ids)
    if (change === undefined) {
      setNotice({ text: `${latest.name} has these images already.` })
      return
    }
    const saved = await changeWorkflow(latest.id, {
      revision: latest.revision,
      change,
    })
    workflowLists.put(client, workflowSummaryOf(saved))
    void reconcilePipeline(saved.id, saved)
    setNotice({ text: `Added ${imagesText(ids.length)} to ${latest.name}.` })
    onChanged()
  }

  async function runWorkflowOn(workflow: WorkflowRef): Promise<void> {
    start()
    await run.mutateAsync({ workflowId: workflow.id, sourceIds: ids })
    setNotice({
      text: `Started a run of ${workflow.name} on ${imagesText(ids.length)}.`,
      run: workflow,
    })
  }

  async function deleteSelected(): Promise<void> {
    start()
    try {
      const outcome = await removeMany(ids)
      setProblems(refusalLines(selected, outcome.refused))
    } catch (caught) {
      setProblems([errorMessage(caught, DELETE_FAILED)])
    }
    onChanged()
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
