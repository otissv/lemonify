// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import type { JobView } from '@/features/jobs/job-view'
import { ExportFormat } from '@/features/export/export-settings'
import { RunState } from '@/features/workflows/workflow-run'
import type { RunView } from '@/features/workflows/workflow-run'

import { ResultKind } from '../dao/result-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { ErrorKind } from '../errors.ts'
import { JobKind, JobState } from '../jobs/job-types.ts'
import { unused } from '../testing/unused.ts'
import { AgentWorkService } from './agent-work-service.ts'

type Dependencies = ConstructorParameters<typeof AgentWorkService>[0]

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const NOW = '2026-12-01T00:00:00.000Z'

const JOB: JobView = {
  id: 'job-1',
  kind: JobKind.Export,
  state: JobState.Waiting,
  progress: 0,
  ranOnCpu: false,
  result: null,
  error: null,
  documentId: 'doc-1',
  workflowRunId: null,
  createdAt: NOW,
  startedAt: null,
  finishedAt: null,
}

const RUN: RunView = {
  id: 'run-1',
  number: 1,
  workflowId: 'flow-1',
  sourceIds: ['cat'],
  state: RunState.Running,
  createdAt: NOW,
  finishedAt: null,
  jobs: { total: 1, waiting: 1, running: 0, done: 0, failed: 0, cancelled: 0 },
  progress: 0,
  errors: [],
  items: [],
}

let requestExport: ReturnType<
  typeof vi.fn<Dependencies['renders']['requestExport']>
>
let waitUpTo: ReturnType<typeof vi.fn<Dependencies['jobs']['waitUpTo']>>

beforeEach(() => {
  requestExport = vi.fn(async () => JOB)
  waitUpTo = vi.fn(async () => JOB)
})

function service(more: Partial<Dependencies> = {}): AgentWorkService {
  return new AgentWorkService({
    renders: unused<Dependencies['renders']>('renders', { requestExport }),
    documents: unused('documents'),
    masks: unused('masks'),
    focus: unused('focus'),
    jobs: unused<Dependencies['jobs']>('jobs', { waitUpTo }),
    workflows: unused('workflows'),
    results: unused('results'),
    waitMs: 30,
    runCheckMs: 5,
    ...more,
  })
}

describe('work agents ask for', () => {
  it('starts, waits a little, and says how far it is', async () => {
    const { signal } = new AbortController()
    const seen = await service().export(ANN, { documentId: 'doc-1' }, signal)
    expect(waitUpTo).toHaveBeenCalledWith(ANN, 'job-1', 30, signal)
    expect(seen).toEqual({
      id: 'job-1',
      kind: JobKind.Export,
      state: JobState.Waiting,
      progress: 0,
      error: null,
    })
  })

  it('exports with the usual options of the format, but for those given', async () => {
    await service().export(ANN, {
      documentId: 'doc-1',
      format: ExportFormat.Jpeg,
      options: { quality: 50 },
      width: 800,
    })
    const [, documentId, settings] = requestExport.mock.calls[0] ?? []
    expect(documentId).toBe('doc-1')
    expect(settings).toMatchObject({
      width: 800,
      settings: {
        format: ExportFormat.Jpeg,
        keepMetadata: false,
        options: { quality: 50, mozjpeg: expect.any(Boolean) },
      },
    })
  })

  it('gives what was made once it is done', async () => {
    waitUpTo.mockResolvedValue({
      ...JOB,
      state: JobState.Done,
      progress: 1,
      result: { kind: JobKind.Export, resultId: 'res-1' },
    })
    const get = vi.fn(async () => ({
      id: 'res-1',
      ownerId: 'ann',
      kind: ResultKind.Export,
      key: 'key',
      documentId: 'doc-1',
      stepId: null,
      workflowRunId: null,
      fileName: 'poster.png',
      mediaType: 'image/png',
      bytes: 10,
      createdAt: NOW,
    }))
    const seen = await service({ results: { get } }).checkJob(ANN, 'job-1')
    expect(seen.result).toMatchObject({ id: 'res-1', fileName: 'poster.png' })
    expect(seen.result).not.toHaveProperty('ownerId')
  })

  it('waits for a run only so long, and answers with what it made so far', async () => {
    const getRun = vi.fn(async () => RUN)
    const runOutputs = vi.fn(async () => [])
    const run = vi.fn(async () => RUN)
    const work = service({
      workflows: unused<Dependencies['workflows']>('workflows', {
        run,
        getRun,
        runOutputs,
      }),
    })
    const seen = await work.startRun(ANN, {
      workflowId: 'flow-1',
      imageIds: ['cat'],
    })
    expect(run).toHaveBeenCalledWith(ANN, 'flow-1', { sourceIds: ['cat'] })
    expect(seen).toEqual({ run: RUN, outputs: [] })
    expect(getRun.mock.calls.length).toBeGreaterThan(1)

    const done = { ...RUN, state: RunState.Done }
    getRun.mockResolvedValue(done)
    getRun.mockClear()
    expect((await work.checkRun(ANN, 'run-1')).run.state).toBe(RunState.Done)
    expect(getRun).toHaveBeenCalledTimes(1)
  })

  it('is refused before anything starts when the input is wrong', async () => {
    for (const attempt of [
      service().export(ANN, { documentId: 'doc-1', format: 'doc' }),
      service().runAiStep(ANN, { documentId: 'doc-1' }),
      service().startRun(ANN, { workflowId: 'flow-1', imageIds: [] }),
    ]) {
      await expect(attempt).rejects.toMatchObject({
        kind: ErrorKind.Validation,
      })
    }
    expect(requestExport).not.toHaveBeenCalled()
  })
})
