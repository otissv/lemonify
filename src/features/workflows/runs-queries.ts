import { mutationOptions, queryOptions } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'

import type { Page } from '@/features/lists/list-query'
import { runListQuerySchema } from '@/features/workflows/workflow-requests'
import type { RunView } from '@/features/workflows/workflow-run'
import {
  cancelRun,
  deleteRun,
  getRun,
  listRuns,
  runWorkflow,
} from '@/features/workflows/workflows-client'
import type { RunListQuery } from '@/features/workflows/workflows-client'

/** Every list of runs this tab holds. */
const LISTS = ['runs', 'list'] as const
const NOT_FOUND_STATUS = 404

/** One page of the runs, as asked for; what is left out is what the API takes it to be. */
export function runListQuery(asked: Partial<RunListQuery>) {
  const query: RunListQuery = runListQuerySchema.parse(asked)
  return queryOptions({
    queryKey: [...LISTS, query] as const,
    queryFn: ({ signal }) => listRuns(query, signal),
  })
}

function changeItems(
  client: QueryClient,
  change: (items: RunView[]) => RunView[],
): void {
  client.setQueriesData<Page<RunView>>({ queryKey: LISTS }, (page) =>
    page === undefined ? page : { ...page, items: change(page.items) },
  )
}

function isHeld(client: QueryClient, runId: string): boolean {
  const pages = client.getQueriesData<Page<RunView>>({ queryKey: LISTS })
  return pages.some(([, page]) => page?.items.some(({ id }) => id === runId))
}

/** Shows the run as it was answered; an answer sent before the run ended does not set it going again. */
function putRun(client: QueryClient, run: RunView): void {
  changeItems(client, (items) =>
    items.map((each) => {
      const isLate = each.finishedAt !== null && run.finishedAt === null
      return each.id === run.id && !isLate ? run : each
    }),
  )
}

/** Puts a run just started first in the lists that start with the newest. */
function addRun(client: QueryClient, run: RunView): void {
  const held = client.getQueriesData<Page<RunView>>({ queryKey: LISTS })
  for (const [queryKey, page] of held) {
    const { q, sort, workflowId, after, before } = queryKey[
      LISTS.length
    ] as RunListQuery
    if (page === undefined || q !== '' || sort !== 'newest') continue
    if (after !== undefined || before !== undefined) continue
    if (workflowId !== undefined && workflowId !== run.workflowId) continue
    client.setQueryData(queryKey, { ...page, items: [run, ...page.items] })
  }
}

function dropRun(client: QueryClient, runId: string): void {
  changeItems(client, (items) => items.filter(({ id }) => id !== runId))
}

function readListsAgain(client: QueryClient): Promise<void> {
  return client.invalidateQueries({ queryKey: LISTS })
}

function isGone(error: unknown): boolean {
  return (
    error instanceof Error &&
    'status' in error &&
    error.status === NOT_FOUND_STATUS
  )
}

/** A run started, got further, ended or was deleted somewhere else: reads that run, or the lists when none of them has it yet. */
export async function runChanged(
  client: QueryClient,
  runId: string,
): Promise<void> {
  if (!isHeld(client, runId)) return readListsAgain(client)
  try {
    putRun(client, await getRun(runId))
  } catch (error) {
    if (!isGone(error)) throw error
    dropRun(client, runId)
  }
}

type NewRun = {
  workflowId: string
  /** The input images to run on; all of them when left out. */
  sourceIds?: ReadonlyArray<string>
}

/** Starts a run, which goes first in the lists that start with the newest. */
export function startRunOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ workflowId, sourceIds }: NewRun) =>
      runWorkflow(
        workflowId,
        sourceIds === undefined ? {} : { sourceIds: [...sourceIds] },
      ),
    // A live update may have shown it already, further than it was then.
    onSuccess: (run) => {
      if (!isHeld(client, run.id)) addRun(client, run)
    },
  })
}

export function cancelRunOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id }: RunView) => cancelRun(id),
    onSuccess: (run) => {
      putRun(client, run)
    },
  })
}

/** Takes the run out of the lists at once; they are read again when it may not be deleted. */
export function deleteRunOptions(client: QueryClient) {
  return mutationOptions({
    mutationFn: ({ id }: RunView) => deleteRun(id),
    onMutate: async ({ id }) => {
      await client.cancelQueries({ queryKey: LISTS })
      dropRun(client, id)
    },
    onError: () => readListsAgain(client),
  })
}
