import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useParams } from '@tanstack/react-router'

import { SidebarGroup, SidebarMenu } from '@/components/ui/sidebar'
import { OpenNow, SidebarList } from '@/features/app/sidebar-list'
import { WorkflowItem } from '@/features/app/workflow-item'
import { useListParams } from '@/features/lists/use-list-params'
import { AddWorkflowDialog } from '@/features/workflows/add-workflow-dialog'
import {
  WORKFLOW_LIST,
  WORKFLOW_SORT_NAMES,
} from '@/features/workflows/workflow-list-options'
import { deleteWorkflowOptions } from '@/features/workflows/workflow-mutations'
import { workflowSummaryOf } from '@/features/workflows/workflow-view'
import type { WorkflowSummary } from '@/features/workflows/workflow-view'
import { workflowListQuery } from '@/features/workflows/workflows-queries'
import { errorMessage } from '@/lib/error-message'
import { usePipelineStore, workflowSession } from '@/store/pipeline-store'

const DELETE_FAILED = 'The workflow could not be deleted.'
const NO_ROWS: ReadonlyArray<WorkflowSummary> = []

interface WorkflowsProps {
  listed: ReadonlyArray<WorkflowSummary>
  onDelete: (workflow: WorkflowSummary) => void
}

/** The workflow on screen, when the rows leave it out. */
function OpenWorkflow({
  listed,
  onDelete,
}: WorkflowsProps): React.JSX.Element | null {
  const { id = '' } = useParams({ strict: false })
  const view = usePipelineStore(
    (state) => workflowSession(state, id)?.confirmed,
  )
  if (view === undefined || listed.some((row) => row.id === id)) return null
  return (
    <OpenNow>
      <SidebarMenu aria-label="Workflow open now">
        <WorkflowItem
          key={id}
          workflow={workflowSummaryOf(view)}
          active
          neighbourId={listed[0]?.id}
          onDelete={onDelete}
        />
      </SidebarMenu>
    </OpenNow>
  )
}

function WorkflowRows({ listed, onDelete }: WorkflowsProps): React.JSX.Element {
  const { id: activeId } = useParams({ strict: false })
  return (
    <SidebarMenu aria-label="Workflows">
      {listed.map((workflow, index) => (
        <WorkflowItem
          key={workflow.id}
          workflow={workflow}
          active={workflow.id === activeId}
          neighbourId={(listed[index + 1] ?? listed[index - 1])?.id}
          onDelete={onDelete}
        />
      ))}
    </SidebarMenu>
  )
}

/** The person's workflows in the sidebar, and the button that adds one. */
export function WorkflowList(): React.JSX.Element {
  const controls = useListParams(WORKFLOW_LIST)
  const { q = '', sort, after, before } = controls.params
  const result = useQuery({
    ...workflowListQuery({ q, sort, after, before }),
    placeholderData: keepPreviousData,
  })
  const removal = useMutation(deleteWorkflowOptions(useQueryClient()))
  const rows = result.data?.items ?? NO_ROWS

  function handleDelete(row: WorkflowSummary): void {
    removal.mutate({ row })
  }

  return (
    <>
      <SidebarGroup className="p-4 pb-0">
        <AddWorkflowDialog />
      </SidebarGroup>
      <SidebarList
        plural="workflows"
        sortNames={WORKFLOW_SORT_NAMES}
        controls={controls}
        result={result}
        empty={
          <p role="status" className="px-2 text-body-md text-muted-foreground">
            No workflows yet.
          </p>
        }
      >
        {!result.isPending && (
          <OpenWorkflow listed={rows} onDelete={handleDelete} />
        )}
        {rows.length > 0 && (
          <WorkflowRows listed={rows} onDelete={handleDelete} />
        )}
        {removal.error && (
          <p role="alert" className="px-2 text-caption text-destructive">
            {errorMessage(removal.error, DELETE_FAILED)}
          </p>
        )}
      </SidebarList>
    </>
  )
}
