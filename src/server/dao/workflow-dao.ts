import type { WorkflowHistoryPatch } from '@/features/workflows/workflow-change'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import type { UsedSnapshot } from '@/features/workflows/used-snapshot'

export const STALE_WORKFLOW_MESSAGE =
  'This workflow was changed somewhere else. Reload it to see the latest version.'

/** Why a workflow was not saved: an image it names is gone, perhaps deleted while the change was being made. */
export const MISSING_WORKFLOW_IMAGE_MESSAGE =
  'An image in this workflow no longer exists.'

export type WorkflowRecord = {
  id: string
  ownerId: string
  name: string
  definition: WorkflowDefinition
  revision: number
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

export enum RunState {
  Running = 'running',
  Done = 'done',
  Failed = 'failed',
  Cancelled = 'cancelled',
}

export type WorkflowRunRecord = {
  id: string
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

/** Storage for Workflows and their runs. */
export interface WorkflowDao {
  /**
   * Stores the Workflow and links it to every Source its definition uses
   * (`workflowSourceIds`), so none of them can be deleted while it does. This
   * and every other write of a definition is refused with a ValidationError
   * when a Source it names does not exist.
   */
  insert(workflow: WorkflowRecord): Promise<void>
  findById(id: string): Promise<WorkflowRecord | null>
  /** Most recently changed first. */
  listByOwner(ownerId: string): Promise<WorkflowRecord[]>
  /** The Workflows whose definition uses the Source now, of any User, most recently changed first. */
  listBySource(sourceId: string): Promise<WorkflowRecord[]>
  /** The Workflows whose pipeline uses this LUT, most recently changed first. */
  listByLut(lutId: string): Promise<WorkflowRecord[]>
  rename(id: string, name: string, now: string): Promise<WorkflowRecord>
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
  insertRun(run: WorkflowRunRecord): Promise<void>
  /** Removes a run that never got started, with any Jobs it has. */
  deleteRun(id: string): Promise<void>
  findRun(id: string): Promise<WorkflowRunRecord | null>
  /** Newest first, optionally only the runs of one Workflow. */
  listRuns(ownerId: string, workflowId?: string): Promise<WorkflowRunRecord[]>
  updateRunState(
    id: string,
    state: RunState,
    finishedAt: string | null,
  ): Promise<void>
}
