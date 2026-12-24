import type { WorkflowHistoryPatch } from '@/features/workflows/workflow-change'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import type { UsedSnapshot } from '@/features/workflows/used-snapshot'
import type {
  WorkflowSort,
  WorkflowSummary,
} from '@/features/workflows/workflow-view'
import type { RunState } from '@/features/workflows/workflow-run'
import { ConflictError } from '../errors.ts'
import type { PageRequest } from '../lists/page.ts'

export const STALE_WORKFLOW_MESSAGE =
  'This workflow was changed somewhere else. Reload it to see the latest version.'

export const STALE_WORKFLOW_DETAILS_MESSAGE =
  'This workflow was renamed somewhere else. Look at it again, then make your change.'

/** Another of the owner's Workflows has the name, in upper or lower case. */
export function nameInUse(cause?: unknown): ConflictError {
  return new ConflictError('A workflow with this name already exists.', {
    code: 'name_in_use',
    field: 'name',
    cause,
  })
}

/** Why a workflow was not saved: an image it names is gone, perhaps deleted while the change was being made. */
export const MISSING_WORKFLOW_IMAGE_MESSAGE =
  'An image in this workflow no longer exists.'

export type WorkflowRecord = {
  id: string
  ownerId: string
  name: string
  definition: WorkflowDefinition
  revision: number
  /** Rises with the name, and not with the definition. */
  detailsRevision: number
  /** The position the next change will take; entries below it are applied. */
  historyCursor: number
  createdAt: string
  updatedAt: string
}

export type WorkflowHistoryEntryRecord = {
  workflowId: string
  position: number
  patch: WorkflowHistoryPatch
  createdAt: string
}

export type RecordedWorkflowChange = {
  id: string
  expectedRevision: number
  definition: WorkflowDefinition
  patch: WorkflowHistoryPatch
  maxEntries: number
  now: string
}

export type MovedWorkflowCursor = {
  id: string
  expectedRevision: number
  definition: WorkflowDefinition
  cursor: number
  now: string
}

/** Which of the owner's Workflows to list, and how. */
export type WorkflowListView = {
  /** Found anywhere in the name, in upper or lower case; empty for all. */
  search: string
  sort: WorkflowSort
}

/** A row of the list, with what it is sorted on. */
export type WorkflowListItem = { summary: WorkflowSummary; key: string }

export type WorkflowRename = {
  id: string
  ownerId: string
  expectedRevision: number
  name: string
  now: string
}

/** Which of the owner's runs to list. */
export type RunListView = {
  /** Found anywhere in the name of the run's Workflow; empty for all. */
  search: string
  workflowId?: string
}

export type WorkflowRunRecord = {
  id: string
  /** Counts the runs of its Workflow from 1, so a run keeps its name when others are deleted. */
  number: number
  /** Null once the Workflow it came from was deleted; the run keeps its own copy of the definition. */
  workflowId: string | null
  ownerId: string
  /** The definition as it was when the run started, so editing the Workflow mid-run changes nothing. */
  definition: WorkflowDefinition
  /** The documents and workflows its layers use, as they were when it started, for the same reason. */
  used: UsedSnapshot
  state: RunState
  createdAt: string
  finishedAt: string | null
}

export type NewWorkflowRun = Omit<WorkflowRunRecord, 'number'>

/** Storage for Workflows and their runs. */
export interface WorkflowDao {
  /**
   * Stores the Workflow and links it to every Source its definition uses
   * (`workflowSourceIds`), so none of them can be deleted while it does. This
   * and every other write of a definition is refused with a ValidationError
   * when a Source it names does not exist. A name another of the owner's
   * Workflows has is refused with `nameInUse`.
   */
  insert(workflow: WorkflowRecord): Promise<void>
  findById(id: string): Promise<WorkflowRecord | null>
  /** One page of the owner's list, reading only what the list shows. */
  listPage(
    ownerId: string,
    view: WorkflowListView,
    request: PageRequest,
  ): Promise<WorkflowListItem[]>
  /** The names of all the owner's Workflows. */
  listNames(ownerId: string): Promise<string[]>
  /** Every Workflow in full, most recently changed first. */
  listByOwner(ownerId: string): Promise<WorkflowRecord[]>
  /** The Workflows whose definition uses the Source now, of any User, most recently changed first. */
  listBySource(sourceId: string): Promise<WorkflowRecord[]>
  /** The Workflows whose pipeline uses this LUT, most recently changed first. */
  listByLut(lutId: string): Promise<WorkflowRecord[]>
  /**
   * Gives the Workflow a new name and raises its details revision. Fails with
   * a ConflictError when that has moved on, with `nameInUse` when another of
   * the owner's Workflows has the name, and with a NotFoundError when the
   * owner has no such Workflow.
   */
  updateDetails(rename: WorkflowRename): Promise<WorkflowSummary>
  /**
   * Writes the new definition, drops the undone entries, records the patch at
   * the cursor, trims the oldest entries beyond `maxEntries` and raises the
   * revision, all in one transaction; a ConflictError when `expectedRevision`
   * is not the stored one.
   */
  applyChange(change: RecordedWorkflowChange): Promise<WorkflowRecord>
  /** Writes the definition an undo or redo produced and moves the cursor, with the same revision check. */
  moveCursor(move: MovedWorkflowCursor): Promise<WorkflowRecord>
  findEntry(
    workflowId: string,
    position: number,
  ): Promise<WorkflowHistoryEntryRecord | null>
  /** The entries from position `from` up to but not including `to`, in order; positions it does not hold are left out. */
  listEntries(
    workflowId: string,
    from: number,
    to: number,
  ): Promise<WorkflowHistoryEntryRecord[]>
  /** Removes the Workflow and its Edit history; its runs stay. */
  delete(id: string): Promise<void>
  /** Stores the run with the next number of its Workflow. */
  insertRun(run: NewWorkflowRun): Promise<WorkflowRunRecord>
  /** Removes a run that never got started, with any Jobs it has. */
  deleteRun(id: string): Promise<void>
  findRun(id: string): Promise<WorkflowRunRecord | null>
  /** One page of the owner's runs, by when they started. */
  listRuns(
    ownerId: string,
    view: RunListView,
    request: PageRequest,
  ): Promise<WorkflowRunRecord[]>
  /** The runs that say they are running though none of their Jobs is, started before `cutoff`: what should have ended them was stopped first. */
  listEndedRuns(cutoff: string): Promise<WorkflowRunRecord[]>
  /** Says how a running run ended. Returns whether it was still running, so of several that find it over one ends it. */
  endRun(id: string, state: RunState, finishedAt: string): Promise<boolean>
}
