import { RunState } from '@/features/workflows/workflow-run'
import { workflowSourceIds } from '@/features/workflows/workflow'
import { definitionLutIds } from '@/features/workflows/workflow'
import type { WorkflowDefinition } from '@/features/workflows/workflow'

import { ConflictError, NotFoundError, ValidationError } from '../../errors.ts'
import type {
  WorkflowSort,
  WorkflowSummary,
} from '@/features/workflows/workflow-view'
import type { PageRequest } from '../../lists/page.ts'
import {
  MISSING_WORKFLOW_IMAGE_MESSAGE,
  STALE_WORKFLOW_DETAILS_MESSAGE,
  STALE_WORKFLOW_MESSAGE,
  nameInUse,
} from '../workflow-dao.ts'
import { pageItems } from './page-rows.ts'
import type { MemoryStore } from './store.ts'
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

const MISSING = 'That workflow does not exist.'

const KEYS: Record<WorkflowSort, (workflow: WorkflowRecord) => string> = {
  changed: ({ updatedAt }) => updatedAt,
  newest: ({ createdAt }) => createdAt,
  name: ({ name }) => name.toLowerCase(),
}

function summaryOf({
  id,
  name,
  revision,
  detailsRevision,
  updatedAt,
}: WorkflowRecord): WorkflowSummary {
  return { id, name, revision, detailsRevision, updatedAt }
}

/** Workflows in memory, sharing the store's Sources so a Source a Workflow uses cannot be deleted, as the database's foreign keys keep it. */
export class MemoryWorkflowDao implements WorkflowDao {
  readonly #store: MemoryStore
  readonly #workflows = new Map<string, WorkflowRecord>()
  readonly #entries = new Map<string, WorkflowHistoryEntryRecord[]>()
  readonly #runs = new Map<string, WorkflowRunRecord>()

  constructor(store: MemoryStore) {
    this.#store = store
  }

  /** The Sources the definition uses; refused, before anything is written, when one does not exist. */
  #operands(definition: WorkflowDefinition): Set<string> {
    const ids = new Set(workflowSourceIds(definition))
    for (const id of ids) {
      if (!this.#store.sources.has(id)) {
        throw new ValidationError(MISSING_WORKFLOW_IMAGE_MESSAGE)
      }
    }
    return ids
  }

  #requireFreeName({
    id,
    ownerId,
    name,
  }: Pick<WorkflowRecord, 'id' | 'ownerId' | 'name'>): void {
    for (const other of this.#workflows.values()) {
      if (other.ownerId !== ownerId || other.id === id) continue
      if (other.name.toLowerCase() === name.toLowerCase()) throw nameInUse()
    }
  }

  async insert(workflow: WorkflowRecord): Promise<void> {
    this.#requireFreeName(workflow)
    const operands = this.#operands(workflow.definition)
    this.#workflows.set(workflow.id, structuredClone(workflow))
    this.#store.workflowOperands.set(workflow.id, operands)
    this.#linkLuts(workflow)
  }

  async findById(id: string): Promise<WorkflowRecord | null> {
    const found = this.#workflows.get(id)
    return found === undefined ? null : structuredClone(found)
  }

  async listPage(
    ownerId: string,
    { search, sort }: WorkflowListView,
    request: PageRequest,
  ): Promise<WorkflowListItem[]> {
    const items: WorkflowListItem[] = []
    for (const workflow of await this.listByOwner(ownerId)) {
      if (!this.#isNamed(workflow.id, search)) continue
      items.push({ summary: summaryOf(workflow), key: KEYS[sort](workflow) })
    }
    return pageItems(
      items,
      ({ summary, key }) => ({ key, id: summary.id }),
      request,
    )
  }

  /** Whether the search finds the Workflow; an empty one finds every one, those gone included. */
  #isNamed(id: string | null, search: string): boolean {
    if (search === '') return true
    const name = id === null ? undefined : this.#workflows.get(id)?.name
    return name?.toLowerCase().includes(search.toLowerCase()) ?? false
  }

  async listNames(ownerId: string): Promise<string[]> {
    return (await this.listByOwner(ownerId)).map(({ name }) => name)
  }

  async listByOwner(ownerId: string): Promise<WorkflowRecord[]> {
    return [...this.#workflows.values()]
      .filter((workflow) => workflow.ownerId === ownerId)
      .sort(
        (a, b) =>
          b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
      )
      .map((workflow) => structuredClone(workflow))
  }

  #linkLuts({ id, definition }: WorkflowRecord): void {
    this.#store.workflowLuts.set(id, new Set(definitionLutIds(definition)))
  }

  async listByLut(lutId: string): Promise<WorkflowRecord[]> {
    const using: WorkflowRecord[] = []
    for (const workflow of this.#workflows.values()) {
      if (this.#store.workflowLuts.get(workflow.id)?.has(lutId)) {
        using.push(structuredClone(workflow))
      }
    }
    return using.sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
    )
  }

  async listBySource(sourceId: string): Promise<WorkflowRecord[]> {
    const using: WorkflowRecord[] = []
    for (const workflow of this.#workflows.values()) {
      if (this.#store.workflowOperands.get(workflow.id)?.has(sourceId)) {
        using.push(structuredClone(workflow))
      }
    }
    return using.sort(
      (a, b) =>
        b.updatedAt.localeCompare(a.updatedAt) || a.id.localeCompare(b.id),
    )
  }

  async updateDetails({
    id,
    ownerId,
    expectedRevision,
    name,
    now,
  }: WorkflowRename): Promise<WorkflowSummary> {
    const found = this.#workflows.get(id)
    if (found === undefined || found.ownerId !== ownerId) {
      throw new NotFoundError(MISSING)
    }
    if (found.detailsRevision !== expectedRevision) {
      throw new ConflictError(STALE_WORKFLOW_DETAILS_MESSAGE, {
        code: 'out_of_date',
        field: 'detailsRevision',
      })
    }
    this.#requireFreeName({ id, ownerId, name })
    const next: WorkflowRecord = {
      ...found,
      name,
      detailsRevision: expectedRevision + 1,
      updatedAt: now,
    }
    this.#workflows.set(id, next)
    return summaryOf(next)
  }

  #locked(id: string, expectedRevision: number): WorkflowRecord {
    const found = this.#workflows.get(id)
    if (found === undefined) throw new NotFoundError(MISSING)
    if (found.revision !== expectedRevision) {
      throw new ConflictError(STALE_WORKFLOW_MESSAGE, { code: 'out_of_date' })
    }
    return found
  }

  async applyChange(change: RecordedWorkflowChange): Promise<WorkflowRecord> {
    const found = this.#locked(change.id, change.expectedRevision)
    const operands = this.#operands(change.definition)
    const cursor = found.historyCursor + 1
    const kept = (this.#entries.get(change.id) ?? []).filter(
      ({ position }) =>
        position < found.historyCursor &&
        position >= cursor - change.maxEntries,
    )
    kept.push({
      workflowId: change.id,
      position: found.historyCursor,
      patch: structuredClone(change.patch),
      createdAt: change.now,
    })
    this.#entries.set(change.id, kept)
    const next: WorkflowRecord = {
      ...found,
      definition: structuredClone(change.definition),
      revision: found.revision + 1,
      historyCursor: cursor,
      updatedAt: change.now,
    }
    this.#workflows.set(change.id, next)
    this.#store.workflowOperands.set(change.id, operands)
    this.#linkLuts(next)
    return structuredClone(next)
  }

  async moveCursor(move: MovedWorkflowCursor): Promise<WorkflowRecord> {
    const found = this.#locked(move.id, move.expectedRevision)
    const operands = this.#operands(move.definition)
    const next: WorkflowRecord = {
      ...found,
      definition: structuredClone(move.definition),
      revision: found.revision + 1,
      historyCursor: move.cursor,
      updatedAt: move.now,
    }
    this.#workflows.set(move.id, next)
    this.#store.workflowOperands.set(move.id, operands)
    this.#linkLuts(next)
    return structuredClone(next)
  }

  async findEntry(
    workflowId: string,
    position: number,
  ): Promise<WorkflowHistoryEntryRecord | null> {
    const found = (this.#entries.get(workflowId) ?? []).find(
      (entry) => entry.position === position,
    )
    return found === undefined ? null : structuredClone(found)
  }

  async listEntries(
    workflowId: string,
    from: number,
    to: number,
  ): Promise<WorkflowHistoryEntryRecord[]> {
    const listed: WorkflowHistoryEntryRecord[] = []
    for (const entry of this.#entries.get(workflowId) ?? []) {
      if (entry.position >= from && entry.position < to) {
        listed.push(structuredClone(entry))
      }
    }
    return listed.sort((a, b) => a.position - b.position)
  }

  async delete(id: string): Promise<void> {
    this.#store.workflowLuts.delete(id)
    this.#workflows.delete(id)
    this.#entries.delete(id)
    this.#store.workflowOperands.delete(id)
    for (const run of this.#runs.values()) {
      if (run.workflowId === id) run.workflowId = null
    }
  }

  async insertRun(run: NewWorkflowRun): Promise<WorkflowRunRecord> {
    let number = 1
    for (const other of this.#runs.values()) {
      if (other.workflowId !== run.workflowId) continue
      number = Math.max(number, other.number + 1)
    }
    const numbered = { ...run, number }
    this.#runs.set(run.id, structuredClone(numbered))
    return numbered
  }

  async deleteRun(id: string): Promise<void> {
    this.#runs.delete(id)
  }

  async findRun(id: string): Promise<WorkflowRunRecord | null> {
    const found = this.#runs.get(id)
    return found === undefined ? null : structuredClone(found)
  }

  async listRuns(
    ownerId: string,
    { search, workflowId }: RunListView,
    request: PageRequest,
  ): Promise<WorkflowRunRecord[]> {
    const runs = [...this.#runs.values()].filter(
      (run) =>
        run.ownerId === ownerId &&
        (workflowId === undefined || run.workflowId === workflowId) &&
        this.#isNamed(run.workflowId, search),
    )
    const page = pageItems(
      runs,
      ({ id, createdAt }) => ({ key: createdAt, id }),
      request,
    )
    return page.map((run) => structuredClone(run))
  }

  /** It holds no Jobs, so every running run counts as ended. */
  async listEndedRuns(cutoff: string): Promise<WorkflowRunRecord[]> {
    const ended: WorkflowRunRecord[] = []
    for (const run of this.#runs.values()) {
      if (run.state === RunState.Running && run.createdAt < cutoff)
        ended.push({ ...run })
    }
    return ended
  }

  async endRun(
    id: string,
    state: RunState,
    finishedAt: string,
  ): Promise<boolean> {
    const found = this.#runs.get(id)
    if (found?.state !== RunState.Running) return false
    found.state = state
    found.finishedAt = finishedAt
    return true
  }
}
