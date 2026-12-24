import { RunState } from '@/features/workflows/workflow-run'
import { UsedSnapshotSchema } from '@/features/workflows/used-snapshot'
import { definitionLutIds } from '@/features/workflows/workflow'
import { linkLuts } from './lut-links.ts'
import type { UsedSnapshot } from '@/features/workflows/used-snapshot'
import type { Knex } from 'knex'

import { WorkflowHistoryPatchSchema } from '@/features/workflows/workflow-change'
import {
  WorkflowDefinitionSchema,
  workflowSourceIds,
} from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

import {
  ConflictError,
  DataIntegrityError,
  NotFoundError,
  ValidationError,
} from '../../errors.ts'
import {
  MISSING_WORKFLOW_IMAGE_MESSAGE,
  STALE_WORKFLOW_MESSAGE,
} from '../workflow-dao.ts'
import type { WorkflowSummary } from '@/features/workflows/workflow-view'
import type { PageRequest } from '../../lists/page.ts'
import { containing } from './containing.ts'
import { JobState } from '../../jobs/job-types.ts'
import { newsOfRun } from '../../webhooks/webhook-messages.ts'
import { pageRows } from './page-rows.ts'
import { addWebhookNews } from './webhook-dao.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'
import {
  renameWorkflowRow,
  workflowNames,
  workflowPage,
  writingName,
} from './workflow-list.ts'
import type {
  MovedWorkflowCursor,
  NewWorkflowRun,
  RecordedWorkflowChange,
  RunListView,
  WorkflowDao,
  WorkflowHistoryEntryRecord,
  WorkflowListItem,
  WorkflowListView,
  WorkflowRecord,
  WorkflowRename,
  WorkflowRunRecord,
} from '../workflow-dao.ts'

type WorkflowRow = {
  id: string
  owner_id: string
  name: string
  definition: string
  revision: number
  details_revision: number
  history_cursor: number
  created_at: string
  updated_at: string
}

type EntryRow = {
  workflow_id: string
  position: number
  patch: string
  created_at: string
}

type RunRow = {
  id: string
  number: number
  workflow_id: string | null
  owner_id: string
  definition: string
  used: string
  state: string
  created_at: string
  finished_at: string | null
}

const MISSING = 'That workflow does not exist.'
const UNREADABLE = 'A saved workflow could not be read.'
const UNREADABLE_RUN = 'A saved run could not be read.'
const UNREADABLE_EDITS = 'The saved edits of this workflow could not be read.'

function parseDefinition(text: string): WorkflowDefinition {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE, { cause: error })
  }
  const definition = WorkflowDefinitionSchema.safeParse(json)
  if (!definition.success) {
    throw new DataIntegrityError(UNREADABLE, { cause: definition.error })
  }
  return definition.data
}

function toWorkflow(row: WorkflowRow): WorkflowRecord {
  return {
    id: row.id,
    ownerId: row.owner_id,
    name: row.name,
    definition: parseDefinition(row.definition),
    revision: row.revision,
    detailsRevision: row.details_revision,
    historyCursor: row.history_cursor,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toEntry(row: EntryRow): WorkflowHistoryEntryRecord {
  let json: unknown
  try {
    json = JSON.parse(row.patch)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE_EDITS, { cause: error })
  }
  const patch = WorkflowHistoryPatchSchema.safeParse(json)
  if (!patch.success) {
    throw new DataIntegrityError(UNREADABLE_EDITS, { cause: patch.error })
  }
  return {
    workflowId: row.workflow_id,
    position: row.position,
    patch: patch.data,
    createdAt: row.created_at,
  }
}

/** Reads the row and locks it until the transaction ends, so a second change to it waits and then sees this one's revision. */
async function lockedRow(
  trx: Knex.Transaction,
  id: string,
  expectedRevision: number,
): Promise<WorkflowRow> {
  const row: WorkflowRow | undefined = await trx('workflows')
    .where({ id })
    .forUpdate()
    .first()
  if (row === undefined) throw new NotFoundError(MISSING)
  if (row.revision !== expectedRevision) {
    throw new ConflictError(STALE_WORKFLOW_MESSAGE, { code: 'out_of_date' })
  }
  return row
}

async function reload(
  trx: Knex.Transaction,
  id: string,
): Promise<WorkflowRecord> {
  const row: WorkflowRow | undefined = await trx('workflows')
    .where({ id })
    .first()
  if (row === undefined) throw new NotFoundError(MISSING)
  return toWorkflow(row)
}

/**
 * Links the Workflow to the Sources its definition uses now, in the
 * transaction that writes the definition. The links' foreign keys make a
 * delete of a linked Source fail, and a definition naming a deleted Source
 * fail, whichever of the two happens first.
 */
async function linkOperands(
  trx: Knex.Transaction,
  workflowId: string,
  definition: WorkflowDefinition,
): Promise<void> {
  await trx('workflow_operands').where({ workflow_id: workflowId }).delete()
  const rows: Array<{ workflow_id: string; source_id: string }> = []
  for (const sourceId of workflowSourceIds(definition)) {
    rows.push({ workflow_id: workflowId, source_id: sourceId })
  }
  if (rows.length === 0) return
  try {
    await trx('workflow_operands').insert(rows)
  } catch (error) {
    if (isForeignKeyViolation(error)) {
      throw new ValidationError(MISSING_WORKFLOW_IMAGE_MESSAGE, {
        cause: error,
      })
    }
    throw error
  }
}

function parseUsed(text: string): UsedSnapshot {
  let json: unknown
  try {
    json = JSON.parse(text)
  } catch (error) {
    throw new DataIntegrityError(UNREADABLE_RUN, { cause: error })
  }
  const used = UsedSnapshotSchema.safeParse(json)
  if (!used.success) {
    throw new DataIntegrityError(UNREADABLE_RUN, { cause: used.error })
  }
  return used.data
}

function toRun(row: RunRow): WorkflowRunRecord {
  return {
    id: row.id,
    number: row.number,
    workflowId: row.workflow_id,
    ownerId: row.owner_id,
    definition: parseDefinition(row.definition),
    used: parseUsed(row.used),
    state: row.state as RunState,
    createdAt: row.created_at,
    finishedAt: row.finished_at,
  }
}

export class PostgresWorkflowDao implements WorkflowDao {
  readonly #database: Knex

  constructor(database: Knex) {
    this.#database = database
  }

  insert(workflow: WorkflowRecord): Promise<void> {
    return writingName(() => this.#insert(workflow))
  }

  #insert(workflow: WorkflowRecord): Promise<void> {
    return this.#database.transaction(async (trx) => {
      await trx('workflows').insert({
        id: workflow.id,
        owner_id: workflow.ownerId,
        name: workflow.name,
        definition: JSON.stringify(workflow.definition),
        revision: workflow.revision,
        details_revision: workflow.detailsRevision,
        history_cursor: workflow.historyCursor,
        created_at: workflow.createdAt,
        updated_at: workflow.updatedAt,
      })
      await linkOperands(trx, workflow.id, workflow.definition)
      await linkLuts(
        trx,
        'workflow',
        workflow.id,
        definitionLutIds(workflow.definition),
      )
    })
  }

  async findById(id: string): Promise<WorkflowRecord | null> {
    const row: WorkflowRow | undefined = await this.#database('workflows')
      .where({ id })
      .first()
    return row === undefined ? null : toWorkflow(row)
  }

  listPage(
    ownerId: string,
    view: WorkflowListView,
    request: PageRequest,
  ): Promise<WorkflowListItem[]> {
    return workflowPage(this.#database, ownerId, view, request)
  }

  listNames(ownerId: string): Promise<string[]> {
    return workflowNames(this.#database, ownerId)
  }

  updateDetails(rename: WorkflowRename): Promise<WorkflowSummary> {
    return renameWorkflowRow(this.#database, rename)
  }

  async listByOwner(ownerId: string): Promise<WorkflowRecord[]> {
    const rows: WorkflowRow[] = await this.#database('workflows')
      .where({ owner_id: ownerId })
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
    return rows.map(toWorkflow)
  }

  async listBySource(sourceId: string): Promise<WorkflowRecord[]> {
    const rows: WorkflowRow[] = await this.#database('workflows')
      .whereIn(
        'id',
        this.#database('workflow_operands')
          .where({ source_id: sourceId })
          .select('workflow_id'),
      )
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
    return rows.map(toWorkflow)
  }

  async listByLut(lutId: string): Promise<WorkflowRecord[]> {
    const rows: WorkflowRow[] = await this.#database('workflows')
      .whereIn(
        'id',
        this.#database('workflow_luts')
          .where({ lut_id: lutId })
          .select('workflow_id'),
      )
      .orderBy('updated_at', 'desc')
      .orderBy('id', 'asc')
    return rows.map(toWorkflow)
  }

  applyChange(change: RecordedWorkflowChange): Promise<WorkflowRecord> {
    return this.#database.transaction(async (trx) => {
      const row = await lockedRow(trx, change.id, change.expectedRevision)
      await trx('workflow_history')
        .where({ workflow_id: change.id })
        .andWhere('position', '>=', row.history_cursor)
        .delete()
      await trx('workflow_history').insert({
        workflow_id: change.id,
        position: row.history_cursor,
        patch: JSON.stringify(change.patch),
        created_at: change.now,
      })
      const cursor = row.history_cursor + 1
      await trx('workflow_history')
        .where({ workflow_id: change.id })
        .andWhere('position', '<', cursor - change.maxEntries)
        .delete()
      await trx('workflows')
        .where({ id: change.id })
        .update({
          definition: JSON.stringify(change.definition),
          revision: row.revision + 1,
          history_cursor: cursor,
          updated_at: change.now,
        })
      await linkOperands(trx, change.id, change.definition)
      await linkLuts(
        trx,
        'workflow',
        change.id,
        definitionLutIds(change.definition),
      )
      return reload(trx, change.id)
    })
  }

  moveCursor(move: MovedWorkflowCursor): Promise<WorkflowRecord> {
    return this.#database.transaction(async (trx) => {
      const row = await lockedRow(trx, move.id, move.expectedRevision)
      await trx('workflows')
        .where({ id: move.id })
        .update({
          definition: JSON.stringify(move.definition),
          revision: row.revision + 1,
          history_cursor: move.cursor,
          updated_at: move.now,
        })
      await linkOperands(trx, move.id, move.definition)
      await linkLuts(
        trx,
        'workflow',
        move.id,
        definitionLutIds(move.definition),
      )
      return reload(trx, move.id)
    })
  }

  async findEntry(
    workflowId: string,
    position: number,
  ): Promise<WorkflowHistoryEntryRecord | null> {
    const row: EntryRow | undefined = await this.#database('workflow_history')
      .where({ workflow_id: workflowId, position })
      .first()
    return row === undefined ? null : toEntry(row)
  }

  async listEntries(
    workflowId: string,
    from: number,
    to: number,
  ): Promise<WorkflowHistoryEntryRecord[]> {
    const rows: EntryRow[] = await this.#database('workflow_history')
      .where({ workflow_id: workflowId })
      .andWhere('position', '>=', from)
      .andWhere('position', '<', to)
      .orderBy('position', 'asc')
    return rows.map(toEntry)
  }

  async delete(id: string): Promise<void> {
    await this.#database('workflows').where({ id }).delete()
  }

  insertRun(run: NewWorkflowRun): Promise<WorkflowRunRecord> {
    return this.#database.transaction(async (trx) => {
      // Two runs started at once take their numbers one after the other.
      await trx('workflows')
        .where({ id: run.workflowId })
        .forUpdate()
        .first('id')
      const last = await trx('workflow_runs')
        .where({ workflow_id: run.workflowId })
        .max({ number: 'number' })
        .first<{ number: number | null } | undefined>()
      const number = (last?.number ?? 0) + 1
      await trx('workflow_runs').insert({
        id: run.id,
        number,
        workflow_id: run.workflowId,
        owner_id: run.ownerId,
        definition: JSON.stringify(run.definition),
        used: JSON.stringify(run.used),
        state: run.state,
        created_at: run.createdAt,
        finished_at: run.finishedAt,
      })
      return { ...run, number }
    })
  }

  async deleteRun(id: string): Promise<void> {
    await this.#database('workflow_runs').where({ id }).delete()
  }

  async findRun(id: string): Promise<WorkflowRunRecord | null> {
    const row: RunRow | undefined = await this.#database('workflow_runs')
      .where({ id })
      .first()
    return row === undefined ? null : toRun(row)
  }

  async listRuns(
    ownerId: string,
    { search, workflowId }: RunListView,
    request: PageRequest,
  ): Promise<WorkflowRunRecord[]> {
    const query = this.#database('workflow_runs').where({ owner_id: ownerId })
    if (workflowId !== undefined) query.andWhere({ workflow_id: workflowId })
    if (search !== '') {
      query.whereIn(
        'workflow_id',
        this.#database('workflows')
          .whereILike('name', containing(search))
          .select('id'),
      )
    }
    const rows = await pageRows<RunRow>(
      query,
      { key: 'created_at', id: 'id' },
      request,
    )
    return rows.map(toRun)
  }

  async listEndedRuns(cutoff: string): Promise<WorkflowRunRecord[]> {
    const rows: RunRow[] = await this.#database('workflow_runs')
      .where({ state: RunState.Running })
      .andWhere('created_at', '<', cutoff)
      .whereNotExists((query) =>
        query
          .select('id')
          .from('jobs')
          .whereRaw('?? = ??', ['jobs.workflow_run_id', 'workflow_runs.id'])
          .whereIn('jobs.state', [JobState.Waiting, JobState.Running]),
      )
    return rows.map(toRun)
  }

  async endRun(
    id: string,
    state: RunState,
    finishedAt: string,
  ): Promise<boolean> {
    return this.#database.transaction(async (trx) => {
      const ended: RunRow[] = await trx('workflow_runs')
        .where({ id, state: RunState.Running })
        .update({ state, finished_at: finishedAt })
        .returning('*')
      const [row] = ended
      if (row === undefined) return false
      const news = newsOfRun(toRun(row))
      if (news !== null) await addWebhookNews(trx, news)
      return true
    })
  }
}
