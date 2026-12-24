import { MISSING_LUT_MESSAGE, canUseLut } from '../dao/lut-dao.ts'
import type { LutDao } from '../dao/lut-dao.ts'
import { rm } from 'node:fs/promises'
import { writtenIssueMessage } from '../../lib/zod-issue-message.ts'

import {
  InvalidChangeError,
  MAX_HISTORY_ENTRIES,
} from '@/features/pipeline/document-change'
import { leafSteps } from '@/features/pipeline/pipeline'
import {
  pipelineStepLabel,
  stepProblem,
} from '@/features/pipeline/step-problems'
import { workflowProblem } from '@/features/workflows/segments'
import {
  WorkflowDefinitionSchema,
  WorkflowNameSchema,
  createWorkflow,
  MAX_WORKFLOW_NAME_LENGTH,
  nextWorkflowName,
  workflowSourceIds,
  definitionLutIds,
} from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import {
  applyWorkflowChange,
  planWorkflowChange,
} from '@/features/workflows/workflow-change'
import type { WorkflowChange } from '@/features/workflows/workflow-change'
import {
  canRedoIn,
  canUndoIn,
  editHistoryOf,
  historyRange,
} from '@/features/pipeline/edit-history'

import type { AiToolRegistry } from '../ai/ai-tool-registry.ts'
import type { JobDao } from '../dao/job-dao.ts'
import type { SourceDao } from '../dao/source-dao.ts'
import {
  MISSING_WORKFLOW_IMAGE_MESSAGE,
  STALE_WORKFLOW_MESSAGE,
} from '../dao/workflow-dao.ts'
import type {
  WorkflowDao,
  WorkflowRecord,
  WorkflowRunRecord,
} from '../dao/workflow-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { requireOwned } from '../domain/ownership.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import { JobKind, JobState, isTerminal } from '../jobs/job-types.ts'
import type { JobRecord } from '../jobs/job-types.ts'
import {
  openRunArchive,
  runArchiveName,
  writeRunArchive,
} from '../workflows/run-archive.ts'
import type {
  OpenedRunArchive,
  WrittenRunArchive,
} from '../workflows/run-archive.ts'
import { runItems } from '../workflows/run-items.ts'
import { RunState } from '@/features/workflows/workflow-run'
import type { RunJobCounts, RunView } from '@/features/workflows/workflow-run'
import { runWorkDirectory, segmentJobSpec } from '../workflows/run-jobs.ts'
import { FIRST_SEGMENT } from '../workflows/run-segments.ts'
import type { SourceSummary } from '@/features/documents/document'
import type { WorkflowView } from '@/features/workflows/workflow-view'
import type { UsedItems } from './used-items.ts'
import type { Page } from '@/features/lists/list-query'
import {
  freeNameQuerySchema,
  newWorkflowSchema,
  runListQuerySchema,
  workflowDetailsSchema,
  workflowEditSchema,
  workflowListQuerySchema,
  workflowStepSchema,
} from '@/features/workflows/workflow-requests'
import type {
  WorkflowSort,
  WorkflowSummary,
} from '@/features/workflows/workflow-view'
import { uniqueName } from '../../lib/unique-name.ts'
import { pageOf } from '../lists/page.ts'
import { checkedInput } from './checked-input.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import type { JobService } from './job-service.ts'
import type { ResultService } from './result-service.ts'
import { toSourceSummary } from './source-summary.ts'

const MISSING_WORKFLOW = 'That workflow does not exist.'
const MISSING_RUN = 'That run does not exist.'
const NOTHING_CHOSEN = 'Choose at least one image to run the workflow on.'
const CHOSEN_TWICE = 'Each image can be chosen once.'
const NOT_AN_INPUT =
  'This workflow does not have all of these images as input images. Add them to it first.'
const BAD_LIST = 'That is not a way to list workflows.'
const BAD_RUN_LIST = 'That is not a way to list runs.'
const BAD_NAME = 'That name is not valid.'
const BAD_EDIT = 'That change is not valid.'
const NOTHING_TO_UNDO = 'There is nothing to undo.'
const NOTHING_TO_REDO = 'There is nothing to redo.'
const CANCEL_PASSES = 3

/** The images a run made from one Source, in the order of the Output's widths. */
export type RunOutput = {
  source: SourceSummary
  images: Array<{
    resultId: string
    fileName: string
    /** The width asked for, or null when the Output keeps the size. */
    width: number | null
  }>
}

/** How long a run may take from being written down to having its Jobs queued. */
const RUN_START_MS = 60_000

/** Whether an order starts with the greatest: the latest date. */
const DESCENDING: Record<WorkflowSort, boolean> = {
  changed: true,
  newest: true,
  name: false,
}

export type WorkflowServiceDependencies = {
  workflows: WorkflowDao
  sources: SourceDao
  luts: LutDao
  jobs: JobService
  jobDao: JobDao
  registry: AiToolRegistry
  clock: Clock
  ids: IdGenerator
  workRoot: string
  results: ResultService
  /** Tells the person's open tabs what changed. */
  changes: ChangePublisher
  /** The rules for layers that use other documents and workflows, and the copy of them a run keeps. */
  usedItems: UsedItems
}

function asValidation(error: unknown): unknown {
  return error instanceof InvalidChangeError
    ? new ValidationError(error.message, { cause: error })
    : error
}

function cleanName(raw: string): string {
  const parsed = WorkflowNameSchema.safeParse(raw)
  if (!parsed.success) {
    throw new ValidationError(
      writtenIssueMessage(parsed.error, 'Enter a name.'),
    )
  }
  return parsed.data
}

/** The workflow with only the chosen input images, kept in its own order; the workflow as it is when none are chosen. */
function chosenInputs(
  definition: WorkflowDefinition,
  sourceIds: ReadonlyArray<string> | undefined,
): WorkflowDefinition {
  if (sourceIds === undefined) return definition
  if (sourceIds.length === 0) throw new ValidationError(NOTHING_CHOSEN)
  const chosen = new Set(sourceIds)
  if (chosen.size !== sourceIds.length) throw new ValidationError(CHOSEN_TWICE)
  const inputs = definition.inputs.filter((id) => chosen.has(id))
  if (inputs.length !== chosen.size) throw new ValidationError(NOT_AN_INPUT)
  return { ...definition, inputs }
}

/** The Sources in the order the workflow lists them, so a run's outputs come back in that order whatever order its Jobs finished in. */
function inputOrder(definition: WorkflowDefinition): string[] {
  return [...definition.inputs]
}

function countJobs(jobs: ReadonlyArray<JobRecord>): RunJobCounts {
  const counts: RunJobCounts = {
    total: jobs.length,
    waiting: 0,
    running: 0,
    done: 0,
    failed: 0,
    cancelled: 0,
  }
  for (const job of jobs) counts[job.state] += 1
  return counts
}

/** A run is over when every Job is; it is failed if any Job failed, cancelled if any was cancelled, otherwise done. */
export function deriveRunState(jobs: ReadonlyArray<JobRecord>): RunState {
  if (jobs.some((job) => !isTerminal(job.state))) return RunState.Running
  if (jobs.some((job) => job.state === JobState.Failed)) return RunState.Failed
  if (jobs.some((job) => job.state === JobState.Cancelled)) {
    return RunState.Cancelled
  }
  return RunState.Done
}

/**
 * Workflows and their runs. A run is one Job per Source per segment; the
 * state of a run is worked out from its Jobs, so it can never disagree with them.
 */
export class WorkflowService {
  readonly #deps: WorkflowServiceDependencies

  constructor(deps: WorkflowServiceDependencies) {
    this.#deps = deps
  }

  /** Makes the empty workflow a request asks for. */
  make(actor: Actor, input: unknown): Promise<WorkflowView> {
    const { name } = checkedInput(newWorkflowSchema, input, BAD_NAME)
    return this.create(actor, name)
  }

  /** Makes a workflow, numbered after the others when it is given no name. */
  async create(
    actor: Actor,
    name?: string,
    definition?: WorkflowDefinition,
  ): Promise<WorkflowView> {
    const { workflows, clock, ids } = this.#deps
    const cleaned = cleanName(name ?? (await this.freeName(actor)))
    const chosen = this.#parseDefinition(
      definition ?? this.#emptyDefinition(cleaned),
    )
    const id = ids.next()
    await this.#checkDefinition(actor, chosen, id)
    const now = isoNow(clock)
    const record: WorkflowRecord = {
      id,
      ownerId: actor.userId,
      name: cleaned,
      definition: chosen,
      revision: 0,
      detailsRevision: 0,
      historyCursor: 0,
      createdAt: now,
      updatedAt: now,
    }
    await workflows.insert(record)
    this.#announce(actor.userId)
    return this.#workflowView(record)
  }

  /** One page of the User's Workflows, as `workflowListQuerySchema` asks for it. */
  async list(
    actor: Actor,
    input: unknown = {},
  ): Promise<Page<WorkflowSummary>> {
    const query = checkedInput(workflowListQuerySchema, input, BAD_LIST)
    const { q: search, sort } = query
    const page = await pageOf(query, {
      descending: DESCENDING[sort],
      find: (request) =>
        this.#deps.workflows.listPage(actor.userId, { search, sort }, request),
      positionOf: ({ key, summary }) => ({ key, id: summary.id }),
    })
    return { ...page, items: page.items.map(({ summary }) => summary) }
  }

  /** A name no Workflow of the User has: `like`, with a number after it when it is taken, or the next numbered one. */
  async freeName(actor: Actor, like?: string): Promise<string> {
    const names = await this.#deps.workflows.listNames(actor.userId)
    const taken = names.map((name) => ({ name }))
    return like === undefined
      ? nextWorkflowName(taken)
      : uniqueName(like, taken, MAX_WORKFLOW_NAME_LENGTH)
  }

  /** The name a request asks for, to suggest for a new workflow. */
  async suggestName(actor: Actor, input: unknown): Promise<{ name: string }> {
    const { like } = checkedInput(freeNameQuerySchema, input, BAD_NAME)
    return { name: await this.freeName(actor, like) }
  }

  async get(actor: Actor, id: string): Promise<WorkflowView> {
    return this.#workflowView(await this.#owned(actor, id))
  }

  /** Renames a Workflow. The input names the `detailsRevision` it was made on, and is refused when the name was changed since. */
  async update(
    actor: Actor,
    id: string,
    input: unknown,
  ): Promise<WorkflowSummary> {
    const { detailsRevision, name } = checkedInput(
      workflowDetailsSchema,
      input,
      BAD_NAME,
    )
    const updated = await this.#deps.workflows.updateDetails({
      id,
      ownerId: actor.userId,
      expectedRevision: detailsRevision,
      name,
      now: isoNow(this.#deps.clock),
    })
    this.#announceUpdated(actor.userId, updated)
    this.#announce(actor.userId)
    return updated
  }

  /** Makes the change a request asks for, on the revision it names. */
  edit(actor: Actor, id: string, input: unknown): Promise<WorkflowView> {
    const { revision, change } = checkedInput(
      workflowEditSchema,
      input,
      BAD_EDIT,
    )
    return this.change(actor, id, revision, change)
  }

  /** Undoes the last change, on the revision a request names. */
  undoEdit(actor: Actor, id: string, input: unknown): Promise<WorkflowView> {
    const { revision } = checkedInput(workflowStepSchema, input, BAD_EDIT)
    return this.undo(actor, id, revision)
  }

  /** Redoes the change undone last, on the revision a request names. */
  redoEdit(actor: Actor, id: string, input: unknown): Promise<WorkflowView> {
    const { revision } = checkedInput(workflowStepSchema, input, BAD_EDIT)
    return this.redo(actor, id, revision)
  }

  /** Applies one edit as one Edit history entry; `revision` is the one the caller last saw. */
  async change(
    actor: Actor,
    id: string,
    revision: number,
    change: WorkflowChange,
  ): Promise<WorkflowView> {
    const record = await this.#current(actor, id, revision)
    const planned = this.#plan(record.definition, change)
    if (planned === null) return this.#workflowView(record)
    await this.#checkDefinition(actor, planned.definition, id)
    const changed = await this.#deps.workflows.applyChange({
      id,
      expectedRevision: revision,
      definition: planned.definition,
      patch: planned.patch,
      maxEntries: MAX_HISTORY_ENTRIES,
      now: isoNow(this.#deps.clock),
    })
    this.#announceUpdated(actor.userId, changed)
    await this.#announcePicture(actor, id)
    return this.#workflowView(changed)
  }

  undo(actor: Actor, id: string, revision: number): Promise<WorkflowView> {
    return this.#step(actor, id, revision, -1)
  }

  redo(actor: Actor, id: string, revision: number): Promise<WorkflowView> {
    return this.#step(actor, id, revision, 0)
  }

  /** Undo applies the inverse of the entry below the cursor; redo applies the forward change of the entry at the cursor. */
  async #step(
    actor: Actor,
    id: string,
    revision: number,
    offset: -1 | 0,
  ): Promise<WorkflowView> {
    const { workflows, clock } = this.#deps
    const record = await this.#current(actor, id, revision)
    const entry = await workflows.findEntry(id, record.historyCursor + offset)
    if (entry === null) {
      throw offset === -1
        ? new ValidationError(NOTHING_TO_UNDO, { code: 'nothing_to_undo' })
        : new ValidationError(NOTHING_TO_REDO, { code: 'nothing_to_redo' })
    }
    const change = offset === -1 ? entry.patch.inverse : entry.patch.forward
    let definition: WorkflowDefinition
    try {
      definition = applyWorkflowChange(record.definition, change)
    } catch (error) {
      throw asValidation(error)
    }
    await this.#checkDefinition(actor, definition, id)
    const moved = await workflows.moveCursor({
      id,
      expectedRevision: revision,
      definition,
      cursor:
        offset === -1 ? record.historyCursor - 1 : record.historyCursor + 1,
      now: isoNow(clock),
    })
    this.#announceUpdated(actor.userId, moved)
    await this.#announcePicture(actor, id)
    return this.#workflowView(moved)
  }

  async delete(actor: Actor, id: string): Promise<void> {
    await this.#owned(actor, id)
    await this.#deps.usedItems.requireUnused(actor.userId, {
      kind: 'workflow',
      id,
    })
    await this.#deps.workflows.delete(id)
    this.#deps.changes.publish(actor.userId, {
      type: 'workflow.deleted',
      workflowId: id,
    })
    this.#announce(actor.userId)
  }

  /**
   * Starts a run: one Job per input image for the first segment, each drawn on
   * the canvas the workflow's canvas size gives it. `sourceIds` chooses some
   * of the workflow's input images; without it the run takes them all.
   * Everything that can be checked is checked first, so a run never starts
   * half-valid.
   */
  async run(
    actor: Actor,
    id: string,
    options: { sourceIds?: ReadonlyArray<string> } = {},
  ): Promise<RunView> {
    const workflow = await this.#owned(actor, id)
    const definition = chosenInputs(workflow.definition, options.sourceIds)
    const problem = workflowProblem(definition)
    if (problem !== undefined) throw new ValidationError(problem)
    await this.#checkDefinition(actor, definition, workflow.id)
    this.#requireSetUp(definition)
    const { workflows, jobs, registry, clock, ids, usedItems } = this.#deps
    const run = await workflows.insertRun({
      id: ids.next(),
      workflowId: workflow.id,
      ownerId: actor.userId,
      definition,
      used: await usedItems.snapshot(actor.userId, definition.pipeline),
      state: RunState.Running,
      createdAt: isoNow(clock),
      finishedAt: null,
    })
    try {
      await jobs.enqueue(
        actor,
        definition.inputs.map((sourceId) =>
          segmentJobSpec({
            runId: run.id,
            segment: FIRST_SEGMENT,
            index: 0,
            sourceId,
            registry,
          }),
        ),
      )
    } catch (error) {
      await workflows.deleteRun(run.id)
      throw error
    }
    this.#announceRun(run)
    return this.#view(run)
  }

  async getRun(actor: Actor, runId: string): Promise<RunView> {
    return this.#view(await this.#ownedRun(actor, runId))
  }

  /** One page of the User's runs, as `runListQuerySchema` asks for it. */
  async listRuns(actor: Actor, input: unknown = {}): Promise<Page<RunView>> {
    const query = checkedInput(runListQuerySchema, input, BAD_RUN_LIST)
    const { workflows, jobDao } = this.#deps
    const { q: search, workflowId } = query
    const view = { search, ...(workflowId === undefined ? {} : { workflowId }) }
    const page = await pageOf(query, {
      descending: query.sort === 'newest',
      find: (request) => workflows.listRuns(actor.userId, view, request),
      positionOf: ({ id, createdAt }) => ({ key: createdAt, id }),
    })
    const jobs = await jobDao.list(actor.userId, {
      workflowRunIds: page.items.map(({ id }) => id),
    })
    const items: RunView[] = []
    for (const run of page.items) {
      const own = jobs.filter(({ workflowRunId }) => workflowRunId === run.id)
      items.push(await this.#viewWith(run, own))
    }
    return { ...page, items }
  }

  /** Stops a run: waiting Jobs are dropped and running ones asked to stop. A stopping Job queues no next segment. */
  async cancelRun(actor: Actor, runId: string): Promise<RunView> {
    const run = await this.#ownedRun(actor, runId)
    const { jobDao, clock } = this.#deps
    for (let pass = 0; pass < CANCEL_PASSES; pass += 1) {
      const active = await jobDao.listActive({ workflowRunId: run.id })
      if (active.length === 0) break
      for (const job of active)
        await jobDao.requestCancel(job.id, isoNow(clock))
    }
    const view = await this.#view(run)
    this.#announceRun(run)
    return view
  }

  /** Deletes a finished run and, with it, the Results it made. */
  async deleteRun(actor: Actor, runId: string): Promise<void> {
    const run = await this.#ownedRun(actor, runId)
    const view = await this.#view(run)
    if (view.state === RunState.Running) {
      throw new ConflictError('Cancel the run before deleting it.', {
        code: 'run_in_progress',
      })
    }
    await this.#deps.workflows.deleteRun(run.id)
    this.#announceRun(run)
  }

  /** What a run made, grouped by the Source each image came from; only finished items appear. */
  async runOutputs(actor: Actor, runId: string): Promise<RunOutput[]> {
    const run = await this.#ownedRun(actor, runId)
    const { jobDao, sources, results } = this.#deps
    const widths = [...run.definition.output.widths]
    const finished = await jobDao.list(run.ownerId, {
      workflowRunIds: [run.id],
      state: [JobState.Done],
    })
    const outputs: RunOutput[] = []
    for (const job of finished) {
      if (job.result?.kind !== JobKind.RunItem) continue
      if (job.payload.kind !== JobKind.RunItem) continue
      if (job.result.resultIds.length === 0) continue
      const source = await sources.findById(job.payload.sourceId)
      if (source === null) continue
      const images: RunOutput['images'] = []
      for (const [index, resultId] of job.result.resultIds.entries()) {
        const result = await results.get(actor, resultId)
        images.push({
          resultId,
          fileName: result.fileName,
          width: widths[index] ?? null,
        })
      }
      outputs.push({ source: toSourceSummary(source), images })
    }
    const order = inputOrder(run.definition)
    return outputs.sort(
      (left, right) =>
        order.indexOf(left.source.id) - order.indexOf(right.source.id),
    )
  }

  /** Writes every finished image of a run into one zip file at `destination`. */
  async writeRunArchive(
    actor: Actor,
    runId: string,
    destination: string,
  ): Promise<WrittenRunArchive> {
    const run = await this.#ownedRun(actor, runId)
    const workflow =
      run.workflowId === null
        ? null
        : await this.#deps.workflows.findById(run.workflowId)
    return writeRunArchive(
      this.#deps.results,
      actor,
      await this.runOutputs(actor, runId),
      destination,
      runArchiveName(workflow?.name, run.id),
    )
  }

  /** A run's zip file as a download; the file is removed once it has been read. */
  openRunArchive(actor: Actor, runId: string): Promise<OpenedRunArchive> {
    return openRunArchive(this.#deps.workRoot, (destination) =>
      this.writeRunArchive(actor, runId, destination),
    )
  }

  /** Called when a Job ends, so a run that has finished is closed and its work images removed. */
  async onJobFinished(job: JobRecord): Promise<void> {
    if (job.workflowRunId === null) return
    const run = await this.#deps.workflows.findRun(job.workflowRunId)
    if (run === null) return
    await this.#view(run)
  }

  /** Ends the runs whose process stopped after their last Job and before it could, or before it queued one. */
  async closeEndedRuns(): Promise<void> {
    const { workflows, jobDao, clock } = this.#deps
    const cutoff = new Date(clock.now().getTime() - RUN_START_MS).toISOString()
    for (const run of await workflows.listEndedRuns(cutoff)) {
      const jobs = await jobDao.list(run.ownerId, { workflowRunIds: [run.id] })
      const state = jobs.length === 0 ? RunState.Failed : deriveRunState(jobs)
      if (state === RunState.Running) continue
      await this.#end(run, state)
      this.#announceRun(run)
    }
  }

  #announcePicture(actor: Actor, id: string): Promise<void> {
    const { usedItems, changes } = this.#deps
    return usedItems.announcePictureChanged(
      actor.userId,
      { kind: 'workflow', id },
      changes,
    )
  }

  #announceUpdated(
    userId: string,
    record: Pick<WorkflowRecord, 'id' | 'revision' | 'updatedAt'>,
  ): void {
    this.#deps.changes.publish(userId, {
      type: 'workflow.updated',
      workflowId: record.id,
      revision: record.revision,
      updatedAt: record.updatedAt,
    })
  }

  async #workflowView(record: WorkflowRecord): Promise<WorkflowView> {
    const { workflows, usedItems } = this.#deps
    const { ownerId, definition } = record
    const { from, to } = historyRange(record.historyCursor)
    const entries = await workflows.listEntries(record.id, from, to)
    const history = editHistoryOf(entries, record.historyCursor)
    return {
      id: record.id,
      name: record.name,
      ...definition,
      used: await usedItems.namesIn(ownerId, definition.pipeline),
      revision: record.revision,
      detailsRevision: record.detailsRevision,
      canUndo: canUndoIn(history),
      canRedo: canRedoIn(history),
      history,
      createdAt: record.createdAt,
      updatedAt: record.updatedAt,
    }
  }

  /** The workflow, if it is still on the revision the caller saw. */
  async #current(
    actor: Actor,
    id: string,
    revision: number,
  ): Promise<WorkflowRecord> {
    const record = await this.#owned(actor, id)
    if (record.revision !== revision) {
      throw new ConflictError(STALE_WORKFLOW_MESSAGE, {
        code: 'out_of_date',
        field: 'revision',
      })
    }
    return record
  }

  #plan(definition: WorkflowDefinition, change: WorkflowChange) {
    try {
      return planWorkflowChange(definition, change)
    } catch (error) {
      throw asValidation(error)
    }
  }

  #announce(userId: string): void {
    this.#deps.changes.publish(userId, { type: 'workflows.changed' })
  }

  #announceRun({ id, ownerId }: WorkflowRunRecord): void {
    this.#deps.changes.publish(ownerId, { type: 'run.changed', runId: id })
  }

  async #view(run: WorkflowRunRecord): Promise<RunView> {
    const { jobDao } = this.#deps
    const jobs = await jobDao.list(run.ownerId, { workflowRunIds: [run.id] })
    return this.#viewWith(run, jobs)
  }

  async #viewWith(
    run: WorkflowRunRecord,
    jobs: ReadonlyArray<JobRecord>,
  ): Promise<RunView> {
    const { state, finishedAt } = await this.#settled(run, jobs)
    const counts = countJobs(jobs)
    const errors = new Set<string>()
    for (const job of jobs) if (job.error !== null) errors.add(job.error)
    let progress = 0
    for (const job of jobs) progress += isTerminal(job.state) ? 1 : job.progress
    return {
      id: run.id,
      number: run.number,
      workflowId: run.workflowId,
      sourceIds: [...run.definition.inputs],
      state,
      createdAt: run.createdAt,
      finishedAt,
      jobs: counts,
      progress:
        jobs.length === 0
          ? Number(state !== RunState.Running)
          : progress / jobs.length,
      errors: [...errors],
      items: runItems(run.definition.inputs, jobs),
    }
  }

  /** The run, ended when its Jobs are; one that has none yet is only starting. */
  async #settled(
    run: WorkflowRunRecord,
    jobs: ReadonlyArray<JobRecord>,
  ): Promise<WorkflowRunRecord> {
    if (run.state !== RunState.Running || jobs.length === 0) return run
    const state = deriveRunState(jobs)
    return state === RunState.Running ? run : this.#end(run, state)
  }

  /** Several may find the same run over at once: one ends it, and the others take what that one wrote. */
  async #end(
    run: WorkflowRunRecord,
    state: RunState,
  ): Promise<WorkflowRunRecord> {
    const { workflows, clock, workRoot } = this.#deps
    const ended = { ...run, state, finishedAt: isoNow(clock) }
    if (!(await workflows.endRun(run.id, state, ended.finishedAt))) {
      return (await workflows.findRun(run.id)) ?? ended
    }
    await rm(runWorkDirectory(workRoot, run.id), {
      recursive: true,
      force: true,
    })
    return ended
  }

  #emptyDefinition(name: string): WorkflowDefinition {
    const { pipeline, inputs, output, canvasSize } = createWorkflow(name)
    return { pipeline, inputs, output, canvasSize }
  }

  #parseDefinition(definition: WorkflowDefinition): WorkflowDefinition {
    const parsed = WorkflowDefinitionSchema.safeParse(definition)
    if (!parsed.success) {
      throw new ValidationError(
        writtenIssueMessage(parsed.error, 'The workflow is not valid.'),
      )
    }
    return parsed.data
  }

  /** Every image the workflow uses must be the actor's own, and its layers follow the rules for layers that use other items. */
  async #checkDefinition(
    actor: Actor,
    definition: WorkflowDefinition,
    id: string,
  ): Promise<void> {
    await this.#deps.usedItems.check(
      actor.userId,
      { kind: 'workflow', id },
      definition.pipeline,
    )
    for (const step of leafSteps(definition.pipeline)) {
      if (step.kind === 'ai') this.#deps.registry.get(step.tool)
    }
    for (const id of workflowSourceIds(definition)) {
      const source = await this.#deps.sources.findById(id)
      if (source === null || source.ownerId !== actor.userId) {
        throw new ValidationError(MISSING_WORKFLOW_IMAGE_MESSAGE)
      }
    }
    for (const id of definitionLutIds(definition)) {
      if (!canUseLut(await this.#deps.luts.findById(id), actor.userId)) {
        throw new ValidationError(MISSING_LUT_MESSAGE)
      }
    }
  }

  /** Refuses a Sharp step that is on and not set up, saying which one. */
  #requireSetUp(definition: WorkflowDefinition): void {
    for (const step of leafSteps(definition.pipeline)) {
      if ((step.kind !== 'sharp' && step.kind !== 'lut') || !step.enabled)
        continue
      const problem = stepProblem(step)
      if (problem !== undefined) {
        throw new ValidationError(`${pipelineStepLabel(step)}: ${problem}`)
      }
    }
  }

  async #owned(actor: Actor, id: string): Promise<WorkflowRecord> {
    return requireOwned(
      actor,
      await this.#deps.workflows.findById(id),
      MISSING_WORKFLOW,
    )
  }

  async #ownedRun(actor: Actor, id: string): Promise<WorkflowRunRecord> {
    return requireOwned(
      actor,
      await this.#deps.workflows.findRun(id),
      MISSING_RUN,
    )
  }
}
