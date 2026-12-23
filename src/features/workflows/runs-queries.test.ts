import type { QueryClient } from '@tanstack/react-query'
import { MutationObserver } from '@tanstack/react-query'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import {
  deleteRunOptions,
  runChanged,
  runListQuery,
  startRunOptions,
} from '@/features/workflows/runs-queries'
import { RunState } from '@/features/workflows/workflow-run'
import type { RunView } from '@/features/workflows/workflow-run'
import {
  deleteRun,
  getRun,
  listRuns,
  runWorkflow,
} from '@/features/workflows/workflows-client'
import { runPage } from '@/test/workflow-fixtures'

vi.mock('@/features/workflows/workflows-client', () => ({
  cancelRun: vi.fn(),
  deleteRun: vi.fn(),
  getRun: vi.fn(),
  listRuns: vi.fn(),
  runWorkflow: vi.fn(),
}))

const NOW = '2026-01-01T14:02:00.000Z'
const NEWEST = runListQuery({ workflowId: 'w1' })
const OLDEST = runListQuery({ workflowId: 'w1', sort: 'oldest' })
const OTHER = runListQuery({ workflowId: 'w2' })

function run(id: string, overrides: Partial<RunView> = {}): RunView {
  return {
    id,
    number: 1,
    workflowId: 'w1',
    sourceIds: [],
    items: [],
    state: RunState.Running,
    createdAt: NOW,
    finishedAt: null,
    jobs: {
      total: 1,
      waiting: 0,
      running: 1,
      done: 0,
      failed: 0,
      cancelled: 0,
    },
    progress: 0,
    errors: [],
    ...overrides,
  }
}

let client: QueryClient

function idsIn(query: typeof NEWEST): string[] | undefined {
  return client.getQueryData(query.queryKey)?.items.map(({ id }) => id)
}

beforeEach(async () => {
  client = createQueryClient()
  vi.mocked(listRuns).mockResolvedValue(runPage(run('r1')))
  await client.prefetchQuery(NEWEST)
  await client.prefetchQuery(OLDEST)
  vi.mocked(listRuns).mockResolvedValue(runPage())
  await client.prefetchQuery(OTHER)
  vi.mocked(listRuns).mockClear()
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('starting a run', () => {
  it('puts it first in the lists of its workflow that start with the newest, without reading them again', async () => {
    vi.mocked(runWorkflow).mockResolvedValue(run('r2'))

    await new MutationObserver(client, startRunOptions(client)).mutate({
      workflowId: 'w1',
      sourceIds: ['a'],
    })

    expect(runWorkflow).toHaveBeenCalledWith('w1', { sourceIds: ['a'] })
    expect(idsIn(NEWEST)).toEqual(['r2', 'r1'])
    expect(idsIn(OLDEST)).toEqual(['r1'])
    expect(idsIn(OTHER)).toEqual([])
    expect(listRuns).not.toHaveBeenCalled()
  })
})

describe('deleting a run', () => {
  it('takes it out of every list at once', async () => {
    vi.mocked(deleteRun).mockReturnValue(new Promise(() => undefined))

    void new MutationObserver(client, deleteRunOptions(client)).mutate(
      run('r1'),
    )

    await vi.waitFor(() => expect(idsIn(NEWEST)).toEqual([]))
    expect(idsIn(OLDEST)).toEqual([])
  })
})

describe('a run that changed somewhere else', () => {
  it('is read by itself when a list has it', async () => {
    vi.mocked(getRun).mockResolvedValue(
      run('r1', { state: RunState.Done, finishedAt: NOW }),
    )

    await runChanged(client, 'r1')

    expect(client.getQueryData(NEWEST.queryKey)?.items[0]?.state).toBe(
      RunState.Done,
    )
    expect(listRuns).not.toHaveBeenCalled()
  })

  it('does not go again when an answer from before it ended comes last', async () => {
    vi.mocked(getRun)
      .mockResolvedValueOnce(
        run('r1', { state: RunState.Done, finishedAt: NOW }),
      )
      .mockResolvedValueOnce(run('r1'))

    await runChanged(client, 'r1')
    await runChanged(client, 'r1')

    expect(client.getQueryData(NEWEST.queryKey)?.items[0]?.state).toBe(
      RunState.Done,
    )
  })

  it('is taken out when it was deleted', async () => {
    vi.mocked(getRun).mockRejectedValue(
      Object.assign(new Error('That run does not exist.'), { status: 404 }),
    )

    await runChanged(client, 'r1')

    expect(idsIn(NEWEST)).toEqual([])
  })

  it('has the lists read again when none has it yet', async () => {
    await runChanged(client, 'r9')

    expect(getRun).not.toHaveBeenCalled()
    expect(client.getQueryState(NEWEST.queryKey)?.isInvalidated).toBe(true)
  })
})
