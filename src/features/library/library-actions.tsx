import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useId, useState } from 'react'

import { Button } from '@/components/ui/button'
import type { SourceSummary } from '@/features/documents/document'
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
}

/** What can be done with the selected images, and what the last of it did. */
export function LibraryActions({
  selected,
  usage,
  onChanged,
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
    <div className="flex flex-col gap-3">
      <div className="flex flex-col items-stretch gap-2">
        <Button size="sm" onClick={handleOpen}>
          {selected.length === 1
            ? 'Open as new document'
            : 'Open as new documents'}
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setAsking(Asking.Add)}
        >
          Add to workflow…
        </Button>
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setAsking(Asking.Run)}
        >
          Run workflow on these…
        </Button>
        {selected.length === 1 && (
          <Button variant="secondary" size="sm" onClick={handleMoreLikeThis}>
            More like this
          </Button>
        )}
        <Button
          variant="destructive"
          size="sm"
          disabled={blocked}
          aria-describedby={blocked ? reasonId : undefined}
          onClick={() => setAsking(Asking.Delete)}
        >
          Delete
        </Button>
        {blocked && (
          <p id={reasonId} className="text-caption text-muted-foreground">
            {IN_USE}
          </p>
        )}
      </div>
      {actions.notice && <Notice notice={actions.notice} />}
      <Problems lines={actions.problems} />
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
