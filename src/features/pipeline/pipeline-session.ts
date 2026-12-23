import { withLatestName } from '@/features/lists/row-lists'
import type { ListRow } from '@/features/lists/row-lists'
import type { DocumentView } from '@/features/documents/document'
import {
  InvalidChangeError,
  applyChange,
  isDocumentChange,
  planChange,
} from '@/features/pipeline/document-change'
import type {
  DocumentChange,
  HistoryPatch,
} from '@/features/pipeline/document-change'
import {
  EditHistoryStep,
  canRedoIn,
  canUndoIn,
  recordedIn,
  redoIn,
  undoIn,
} from '@/features/pipeline/edit-history'
import type { EditHistory } from '@/features/pipeline/edit-history'
import { withNames } from '@/features/pipeline/named-item'
import type { NamedItem } from '@/features/pipeline/named-item'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { WorkflowDefinition } from '@/features/workflows/workflow'
import {
  applyWorkflowChange,
  planWorkflowChange,
} from '@/features/workflows/workflow-change'
import type {
  WorkflowChange,
  WorkflowHistoryPatch,
} from '@/features/workflows/workflow-change'
import type { WorkflowView } from '@/features/workflows/workflow-view'

/**
 * What the editor asks the server to do next, in the order the person did it.
 * A document takes the changes `isDocumentChange` accepts; a workflow takes
 * those and the few only it has.
 */
export type PipelineOperation =
  | { kind: 'change'; change: WorkflowChange }
  | { kind: 'undo' }
  | { kind: 'redo' }

export type PendingOperation = { id: number; op: PipelineOperation }

type SessionState = {
  pending: ReadonlyArray<PendingOperation>
  /** Why the last operation failed; the session was reloaded from the server. */
  error?: string
  syncing: boolean
}

/**
 * A Document or a Workflow as the editor holds it: the last state the server
 * confirmed, and the operations sent or waiting to be sent one at a time. What
 * is on screen is the confirmed state with the waiting changes applied, so an
 * edit shows at once. Both are pipelines with an Edit history, so they are
 * edited, undone and kept in step with the server by the same code.
 */
export type DocumentSession = SessionState & {
  kind: 'document'
  confirmed: DocumentView
}

export type WorkflowSession = SessionState & {
  kind: 'workflow'
  confirmed: WorkflowView
}

export type PipelineSession = DocumentSession | WorkflowSession

/** A state the server confirmed, with which kind of pipeline it is. */
export type SessionView =
  | { kind: 'document'; view: DocumentView }
  | { kind: 'workflow'; view: WorkflowView }

export function documentSessionOf(
  session: PipelineSession | undefined,
): DocumentSession | undefined {
  return session?.kind === 'document' ? session : undefined
}

export function workflowSessionOf(
  session: PipelineSession | undefined,
): WorkflowSession | undefined {
  return session?.kind === 'workflow' ? session : undefined
}

/**
 * The session with the confirmed state replaced; a state of the other kind
 * changes nothing. A later name is kept, and so are the names of what the
 * layers use: a layer just added here is not in the server's answer yet.
 */
export function withConfirmed(
  session: PipelineSession,
  update: SessionView,
  changes: Partial<SessionState> = {},
): PipelineSession {
  const used = withNames(update.view.used, session.confirmed.used)
  if (session.kind === 'document' && update.kind === 'document') {
    const view = withLatestName(update.view, session.confirmed)
    return { ...session, ...changes, confirmed: { ...view, used } }
  }
  if (session.kind === 'workflow' && update.kind === 'workflow') {
    const view = withLatestName(update.view, session.confirmed)
    return { ...session, ...changes, confirmed: { ...view, used } }
  }
  return session
}

/** The session with another name, saved apart from its edits. */
export function withDetails(
  session: PipelineSession,
  details: Pick<ListRow, 'name' | 'detailsRevision' | 'updatedAt'>,
): PipelineSession {
  return session.kind === 'document'
    ? { ...session, confirmed: { ...session.confirmed, ...details } }
    : { ...session, confirmed: { ...session.confirmed, ...details } }
}

/** The session with other names for what its layers use. */
export function withUsed(
  session: PipelineSession,
  used: ReadonlyArray<NamedItem>,
): PipelineSession {
  return session.kind === 'document'
    ? { ...session, confirmed: { ...session.confirmed, used } }
    : { ...session, confirmed: { ...session.confirmed, used } }
}

export function newSession(
  update: SessionView,
  state: SessionState,
): PipelineSession {
  return update.kind === 'document'
    ? { kind: 'document', confirmed: update.view, ...state }
    : { kind: 'workflow', confirmed: update.view, ...state }
}

function documentChangeOf(change: WorkflowChange): DocumentChange {
  if (!isDocumentChange(change)) {
    throw new InvalidChangeError('A document cannot take that change.')
  }
  return change
}

function definitionOf(view: WorkflowView): WorkflowDefinition {
  return {
    pipeline: view.pipeline,
    canvasSize: view.canvasSize,
    inputs: view.inputs,
    output: view.output,
  }
}

/**
 * A pipeline with the Edit history entries around its cursor: the state the
 * server confirmed, or that state with waiting operations made on it.
 */
export type ReplayBase =
  | {
      kind: 'document'
      pipeline: Pipeline
      history: EditHistory<HistoryPatch>
    }
  | {
      kind: 'workflow'
      definition: WorkflowDefinition
      history: EditHistory<WorkflowHistoryPatch>
    }

export function replayBaseOf(update: SessionView): ReplayBase {
  return update.kind === 'document'
    ? {
        kind: 'document',
        pipeline: update.view.pipeline,
        history: update.view.history,
      }
    : {
        kind: 'workflow',
        definition: definitionOf(update.view),
        history: update.view.history,
      }
}

enum Outcome {
  Applied = 'applied',
  /** The server would refuse it: nothing to undo or redo, or it no longer applies. */
  Refused = 'refused',
  /** An undo or redo of an entry beyond the window; only the server knows what it does. */
  Unknown = 'unknown',
}

type Stepped =
  | { kind: Outcome.Applied; base: ReplayBase }
  | { kind: Outcome.Refused }
  | { kind: Outcome.Unknown }

/** A change made on `base` as the server makes it: recorded in the history unless it changes nothing. Throws an InvalidChangeError when it does not apply. */
function changedOn(base: ReplayBase, change: WorkflowChange): ReplayBase {
  if (base.kind === 'document') {
    const planned = planChange(base.pipeline, documentChangeOf(change))
    if (planned === null) return base
    return {
      kind: 'document',
      pipeline: planned.pipeline,
      history: recordedIn(base.history, planned.patch),
    }
  }
  const planned = planWorkflowChange(base.definition, change)
  if (planned === null) return base
  return {
    kind: 'workflow',
    definition: planned.definition,
    history: recordedIn(base.history, planned.patch),
  }
}

function refusedWhenInvalid(make: () => ReplayBase): Stepped {
  try {
    return { kind: Outcome.Applied, base: make() }
  } catch (error) {
    if (!(error instanceof InvalidChangeError)) throw error
    return { kind: Outcome.Refused }
  }
}

/** An undo or redo made on `base` from the entries sent with it. */
function movedOn(base: ReplayBase, kind: 'undo' | 'redo'): Stepped {
  if (base.kind === 'document') {
    const move = kind === 'undo' ? undoIn(base.history) : redoIn(base.history)
    if (move.kind === EditHistoryStep.None) return { kind: Outcome.Refused }
    if (move.kind === EditHistoryStep.Unknown) return { kind: Outcome.Unknown }
    return refusedWhenInvalid(() => ({
      kind: 'document',
      pipeline: applyChange(base.pipeline, move.change),
      history: move.history,
    }))
  }
  const move = kind === 'undo' ? undoIn(base.history) : redoIn(base.history)
  if (move.kind === EditHistoryStep.None) return { kind: Outcome.Refused }
  if (move.kind === EditHistoryStep.Unknown) return { kind: Outcome.Unknown }
  return refusedWhenInvalid(() => ({
    kind: 'workflow',
    definition: applyWorkflowChange(base.definition, move.change),
    history: move.history,
  }))
}

/** One operation made on `base`; a change that does not apply throws an InvalidChangeError. */
function steppedOn(base: ReplayBase, op: PipelineOperation): Stepped {
  if (op.kind === 'change') {
    return { kind: Outcome.Applied, base: changedOn(base, op.change) }
  }
  return movedOn(base, op.kind)
}

/**
 * The confirmed state with the waiting operations made on it in order: each
 * change as the server makes it, and each undo or redo from the Edit history
 * entries sent with the state, so both show at once. Making them stops at an
 * undo or redo the entries cannot tell (one beyond the window, or one the
 * server will refuse), whose result only the server knows; `stoppedAt` is its
 * index in the waiting operations. `applyEdit` checks that each change
 * applies before it waits, so one that does not throws an InvalidChangeError.
 */
type Walk = { base: ReplayBase; stoppedAt: number | undefined }

/**
 * Walks by session. A session is never changed in place (the store replaces
 * it), so its walk is worked out once however many selectors ask, and the
 * pipeline shown for it keeps its identity.
 */
const walks = new WeakMap<PipelineSession, Walk>()

function walked(session: PipelineSession): Walk {
  const known = walks.get(session)
  if (known !== undefined) return known
  const walk = walkedFresh(session)
  walks.set(session, walk)
  return walk
}

function walkedFresh(session: PipelineSession): Walk {
  let base = replayBaseOf(
    session.kind === 'document'
      ? { kind: 'document', view: session.confirmed }
      : { kind: 'workflow', view: session.confirmed },
  )
  for (const [index, { op }] of session.pending.entries()) {
    const stepped = steppedOn(base, op)
    if (stepped.kind !== Outcome.Applied) return { base, stoppedAt: index }
    base = stepped.base
  }
  return { base, stoppedAt: undefined }
}

/** The workflow on screen: the confirmed one with the waiting operations made on it (see `walked`). */
export function shownWorkflow(session: WorkflowSession): WorkflowDefinition {
  const { base } = walked(session)
  return base.kind === 'workflow'
    ? base.definition
    : definitionOf(session.confirmed)
}

/** The Pipeline on screen, of a document or a workflow; see `walked`. */
export function shownPipeline(session: PipelineSession): Pipeline {
  const { base } = walked(session)
  return base.kind === 'document' ? base.pipeline : base.definition.pipeline
}

/**
 * Whether an undo can be asked for now. Past an undo or redo whose result only
 * the server knows, it can, and the server has the last word.
 */
export function canUndoNow(session: PipelineSession): boolean {
  const { base, stoppedAt } = walked(session)
  return stoppedAt !== undefined || canUndoIn(base.history)
}

/** Whether a redo can be asked for now; past an undo or redo only the server knows, while no change was made after it. */
export function canRedoNow(session: PipelineSession): boolean {
  const { base, stoppedAt } = walked(session)
  if (stoppedAt === undefined) return canRedoIn(base.history)
  return !session.pending
    .slice(stoppedAt)
    .some(({ op }) => op.kind === 'change')
}

/** What the person is told when edits they made could not be kept on top of a change from another tab. */
export const DROPPED_EDITS_MESSAGE =
  'Some of your changes could not be kept, because this was changed in another tab.'

/**
 * The waiting operations, made again on top of a newer state from the server.
 * An edit that still applies is kept; one that no longer does (its step is
 * gone, say) is dropped and counted. An undo or redo is made from the Edit
 * history entries sent with the newer state, and dropped when there is nothing
 * to undo or redo or what it would do no longer applies. One beyond those
 * entries is kept, and what follows it cannot be checked here (only the server
 * knows what it does), so the rest are kept as they are and the server has the
 * last word.
 */
export function replayPending(
  start: ReplayBase,
  pending: ReadonlyArray<PendingOperation>,
): { pending: PendingOperation[]; dropped: number } {
  const kept: PendingOperation[] = []
  let dropped = 0
  let base = start
  let checking = true
  for (const operation of pending) {
    if (!checking) {
      kept.push(operation)
      continue
    }
    const stepped = refusedWhenThrown(base, operation.op)
    if (stepped.kind === Outcome.Refused) {
      dropped += 1
      continue
    }
    kept.push(operation)
    if (stepped.kind === Outcome.Unknown) checking = false
    else base = stepped.base
  }
  return { pending: kept, dropped }
}

function refusedWhenThrown(base: ReplayBase, op: PipelineOperation): Stepped {
  try {
    return steppedOn(base, op)
  } catch (error) {
    if (!(error instanceof InvalidChangeError)) throw error
    return { kind: Outcome.Refused }
  }
}
