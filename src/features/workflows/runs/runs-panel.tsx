import { RiAddLine } from '@remixicon/react'
import {
  keepPreviousData,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query'
import { useState } from 'react'

import { Button } from '@/components/ui/button'
import { ListPager } from '@/features/lists/list-pager'
import type { PagePlace } from '@/features/lists/list-pager'
import { settlePipeline } from '@/features/pipeline/pipeline-sync'
import { NewRunPicker } from '@/features/workflows/runs/new-run-picker'
import { RunDetail } from '@/features/workflows/runs/run-detail'
import { RunList } from '@/features/workflows/runs/run-list'
import { runName } from '@/features/workflows/runs/run-text'
import {
  cancelRunOptions,
  deleteRunOptions,
  runListQuery,
  startRunOptions,
} from '@/features/workflows/runs-queries'
import type { RunView } from '@/features/workflows/workflow-run'
import { errorMessage } from '@/lib/error-message'

interface RunsPanelProps {
  workflowId: string
  /** The workflow's input images, which a run can go over. */
  inputs: ReadonlyArray<string>
  imageName: (sourceId: string) => string
}

/** What the panel shows: a new run being set up, one run, or the newest run. */
type Shown = { kind: 'new' } | { kind: 'run'; id: string } | { kind: 'latest' }

const NO_RUNS: ReadonlyArray<RunView> = []
const LATEST: Shown = { kind: 'latest' }
const PAGE_SIZE = 10
const LOAD_FAILED = 'The runs could not be loaded.'
const RUN_FAILED = 'The run could not be started.'
const CHANGE_FAILED = 'That could not be done.'

function shownRun(
  runs: ReadonlyArray<RunView>,
  shown: Shown,
): RunView | undefined {
  if (shown.kind === 'new') return undefined
  if (shown.kind === 'latest') return runs[0]
  return runs.find(({ id }) => id === shown.id) ?? runs[0]
}

/**
 * The runs of a workflow beside its diagram: starting a run over chosen input
 * images, the runs so far with how far each has got, and the selected run's
 * images and downloads. With no runs yet it opens on choosing images. A live
 * update says when a run got further, so nothing is asked for on a timer.
 */
export function RunsPanel({
  workflowId,
  inputs,
  imageName,
}: RunsPanelProps): React.JSX.Element {
  const client = useQueryClient()
  const [place, setPlace] = useState<PagePlace>({})
  const [shown, setShown] = useState<Shown>(LATEST)
  const { data, error } = useQuery({
    ...runListQuery({ workflowId, limit: PAGE_SIZE, ...place }),
    placeholderData: keepPreviousData,
  })
  const start = useMutation(startRunOptions(client))
  const cancel = useMutation(cancelRunOptions(client))
  const remove = useMutation(deleteRunOptions(client))
  const runs = data?.items ?? NO_RUNS
  const run = shownRun(runs, shown)

  /** Runs the workflow as it is on screen, so the edits still being sent are saved first. */
  async function startRun(sourceIds: string[]): Promise<void> {
    cancel.reset()
    remove.reset()
    await settlePipeline(workflowId)
    start.mutate(
      { workflowId, sourceIds },
      {
        onSuccess: () => {
          setPlace({})
          setShown(LATEST)
        },
      },
    )
  }

  function handleRun(sourceIds: string[]): void {
    void startRun(sourceIds)
  }

  function handleNew(): void {
    setShown({ kind: 'new' })
  }

  function handleCancel(): void {
    setShown(LATEST)
  }

  function handleSelect(runId: string): void {
    setShown({ kind: 'run', id: runId })
  }

  function handleStop(run: RunView): void {
    start.reset()
    remove.reset()
    cancel.mutate(run)
  }

  function handleDelete(run: RunView): void {
    start.reset()
    cancel.reset()
    remove.mutate(run)
  }

  const refused = cancel.error ?? remove.error
  const problem =
    (start.error && errorMessage(start.error, RUN_FAILED)) ??
    (refused && errorMessage(refused, CHANGE_FAILED)) ??
    (error && errorMessage(error, LOAD_FAILED))

  return (
    <div className="flex size-full min-h-0 flex-col gap-3 overflow-y-auto p-4">
      {problem && (
        <p role="alert" className="text-caption text-destructive">
          {problem}
        </p>
      )}
      {runs.length > 0 && (
        <div className="flex flex-col gap-1">
          <div className="flex items-center justify-between">
            <h2 className="text-title-sm">Runs</h2>
            <Button variant="ghost" size="sm" onClick={handleNew}>
              <RiAddLine aria-hidden="true" />
              New run
            </Button>
          </div>
          <RunList
            runs={runs}
            selectedId={run?.id}
            onSelect={handleSelect}
            onStop={handleStop}
          />
        </div>
      )}
      {data && (
        <ListPager label="Pages of runs" page={data} onGoTo={setPlace} />
      )}
      {data === undefined && !error && (
        <p role="status" className="text-caption text-muted-foreground">
          Loading the runs…
        </p>
      )}
      {(data || error) && run === undefined && (
        <NewRunPicker
          inputs={inputs}
          imageName={imageName}
          onRun={handleRun}
          onCancel={runs.length > 0 ? handleCancel : undefined}
        />
      )}
      {run && (
        <RunDetail
          run={run}
          name={runName(run)}
          inputs={inputs}
          imageName={imageName}
          onRun={handleRun}
          onStop={handleStop}
          onDelete={handleDelete}
        />
      )}
    </div>
  )
}
