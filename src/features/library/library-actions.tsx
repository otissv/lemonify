import {
  RiDeleteBinLine,
  RiFileAddLine,
  RiFlowChart,
  RiImageCircleLine,
  RiPlayLine,
} from '@remixicon/react'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useId, useState } from 'react'

import type { SourceSummary } from '@/features/documents/document'
import { LibraryActionButton } from '@/features/library/library-action-button'
import { DeleteImagesDialog } from '@/features/library/delete-images-dialog'
import { similarSearchOf } from '@/features/library/library-search'
import type { LibraryNotice } from '@/features/library/use-library-actions'
import { useLibraryActions } from '@/features/library/use-library-actions'
import type { SourceUsage } from '@/features/library/use-source-usage'
import { WorkflowChoiceDialog } from '@/features/library/workflow-choice-dialog'

const rootRoute = getRouteApi('__root__')

const IN_USE =
  'Remove it from the documents and workflows that use it before deleting it.'
const NO_WORKFLOWS = 'You have no workflows yet.'
const NO_WORKFLOW_HAS_THEM =
  'No workflow has all of these as input images. Add them to one with Add to workflow… first.'

enum Asking {
  Add = 'add',
  Run = 'run',
  Delete = 'delete',
}

function inUse(usage: SourceUsage | undefined): boolean {
  return usage?.state === 'ready' && usage.users.length > 0
}

function Notice({ notice }: { notice: LibraryNotice }): React.JSX.Element {
  return (
    <div role="status" className="flex flex-col gap-1 text-body-md">
      <p>
        {notice.text}{' '}
        {notice.run && (
          <Link
            to="/workflows/$id"
            params={{ id: notice.run.id }}
            className="text-link hover:text-link-active"
          >
            Open {notice.run.name}
          </Link>
        )}
      </p>
      {notice.documents && (
        <ul aria-label="New documents" className="flex flex-col gap-1">
          {notice.documents.map((document) => (
            <li key={document.id} className="truncate">
              <Link
                to="/documents/$id"
                params={{ id: document.id }}
                className="text-link hover:text-link-active"
              >
                Open {document.name}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  )
}

function Problems({
  lines,
}: {
  lines: ReadonlyArray<string>
}): React.JSX.Element | null {
  if (lines.length === 0) return null
  return (
    <div
      role="alert"
      className="flex flex-col gap-1 text-body-md text-destructive"
    >
      {lines.map((line) => (
        <p key={line}>{line}</p>
      ))}
    </div>
  )
}

interface LibraryActionsProps {
  selected: ReadonlyArray<SourceSummary>
  /** What uses the image, when one is selected. */
  usage: SourceUsage | undefined
  onChanged: () => void
  /** What the panel shows above what the last action said, such as the images' facts. */
  children: React.ReactNode
  /** Actions that belong to what is shown, put first in the bar. */
  barActions?: React.ReactNode
}

/** The selected images' panel: what it shows, then what the last action said, and at the bottom a bar of what can be done with them. */
export function LibraryActions({
  selected,
  usage,
  onChanged,
  children,
  barActions,
}: LibraryActionsProps): React.JSX.Element {
  const { workflows } = rootRoute.useLoaderData()
  const actions = useLibraryActions(selected, onChanged)
  const navigate = useNavigate()
  const [only] = selected
  const [asking, setAsking] = useState<Asking | undefined>(undefined)
  const reasonId = useId()
  const blocked = inUse(usage)
  const runnable = workflows.filter((workflow) =>
    selected.every(({ id }) => workflow.inputs.includes(id)),
  )

  function handleClosed(open: boolean): void {
    if (!open) setAsking(undefined)
  }

  async function handleAdd(workflow: {
    id: string
    name: string
  }): Promise<void> {
    await actions.addToWorkflow(workflow)
    setAsking(undefined)
  }

  async function handleRun(workflow: {
    id: string
    name: string
  }): Promise<void> {
    await actions.runWorkflowOn(workflow)
    setAsking(undefined)
  }

  function handleOpen(): void {
    void actions.openAsDocuments()
  }

  function handleMoreLikeThis(): void {
    if (only === undefined) return
    void navigate({ to: '/library', search: similarSearchOf(only.id) })
  }

  function handleDelete(): void {
    setAsking(undefined)
    void actions.deleteSelected()
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4">
        {children}
        {blocked && (
          <span id={reasonId} hidden>
            {IN_USE}
          </span>
        )}
        {actions.notice && <Notice notice={actions.notice} />}
        <Problems lines={actions.problems} />
      </div>
      <div
        role="toolbar"
        aria-label="Image actions"
        className="flex shrink-0 items-center gap-1 border-t px-2 py-1"
      >
        {barActions}
        <LibraryActionButton
          label={
            selected.length === 1
              ? 'Open as new document'
              : 'Open as new documents'
          }
          icon={RiFileAddLine}
          onClick={handleOpen}
        />
        <LibraryActionButton
          label="Add to workflow…"
          icon={RiFlowChart}
          onClick={() => setAsking(Asking.Add)}
        />
        <LibraryActionButton
          label="Run workflow on these…"
          icon={RiPlayLine}
          onClick={() => setAsking(Asking.Run)}
        />
        {selected.length === 1 && (
          <LibraryActionButton
            label="More like this"
            icon={RiImageCircleLine}
            onClick={handleMoreLikeThis}
          />
        )}
        <LibraryActionButton
          label="Delete"
          icon={RiDeleteBinLine}
          destructive
          disabled={blocked}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={() => setAsking(Asking.Delete)}
        />
      </div>
      {asking === Asking.Add && (
        <WorkflowChoiceDialog
          title="Add to workflow"
          description={`Add the selected images to a workflow's input images.`}
          submitLabel="Add"
          workflows={workflows}
          emptyText={NO_WORKFLOWS}
          onOpenChange={handleClosed}
          onChoose={handleAdd}
        />
      )}
      {asking === Asking.Run && (
        <WorkflowChoiceDialog
          title="Run a workflow"
          description="Start a run of a workflow on the selected images."
          submitLabel="Run"
          workflows={runnable}
          emptyText={NO_WORKFLOW_HAS_THEM}
          onOpenChange={handleClosed}
          onChoose={handleRun}
        />
      )}
      {asking === Asking.Delete && (
        <DeleteImagesDialog
          images={selected}
          onOpenChange={handleClosed}
          onConfirm={handleDelete}
        />
      )}
    </div>
  )
}
