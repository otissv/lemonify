import { ORPCError } from '@orpc/client'

import {
  changeDocument,
  getDocument,
  redoDocument,
  undoDocument,
} from '@/features/documents/documents-client'
import { applyRecipeChange } from '@/features/luts/recipe-change'
import {
  changeRecipe,
  getRecipe,
  redoRecipe,
  undoRecipe,
} from '@/features/luts/luts-client'
import type { DocumentChange } from '@/features/pipeline/document-change'
import {
  DROPPED_EDITS_MESSAGE,
  canRedoNow,
  canUndoNow,
  documentChangeOf,
  replayBaseOf,
  replayPending,
  shownPipeline,
  shownWorkflow,
  usedBySession,
  usedIn,
} from '@/features/pipeline/pipeline-session'
import type { DocumentView } from '@/features/documents/document'
import type { RecipeView } from '@/features/luts/recipe-view'
import type { NamedItem } from '@/features/pipeline/named-item'
import type { WorkflowView } from '@/features/workflows/workflow-view'
import type {
  PipelineOperation,
  PipelineSession,
  SessionView,
} from '@/features/pipeline/pipeline-session'
import {
  InvalidChangeError,
  applyChange,
} from '@/features/pipeline/document-change'
import { applyWorkflowChange } from '@/features/workflows/workflow-change'
import type { WorkflowChange } from '@/features/workflows/workflow-change'
import {
  changeWorkflow,
  getWorkflow,
  redoWorkflow,
  undoWorkflow,
} from '@/features/workflows/workflows-client'
import { errorMessage } from '@/lib/error-message'
import { usePipelineStore } from '@/store/pipeline-store'

const SAVE_FAILED = 'The change could not be saved.'

const NOT_FOUND = 'not_found'

const running = new Map<string, Promise<void>>()

function sendToDocument(
  id: string,
  revision: number,
  op: PipelineOperation,
): Promise<DocumentView> {
  if (op.kind === 'undo') return undoDocument(id, revision)
  if (op.kind === 'redo') return redoDocument(id, revision)
  return changeDocument(id, { revision, change: documentChangeOf(op.change) })
}

function sendToWorkflow(
  id: string,
  revision: number,
  op: PipelineOperation,
): Promise<WorkflowView> {
  if (op.kind === 'undo') return undoWorkflow(id, revision)
  if (op.kind === 'redo') return redoWorkflow(id, revision)
  return changeWorkflow(id, { revision, change: op.change })
}

function sendToRecipe(
  id: string,
  revision: number,
  op: PipelineOperation,
): Promise<RecipeView> {
  if (op.kind === 'undo') return undoRecipe(id, { revision })
  if (op.kind === 'redo') return redoRecipe(id, { revision })
  return changeRecipe(id, { revision, change: documentChangeOf(op.change) })
}

async function send(
  { kind, confirmed: { id, revision } }: PipelineSession,
  op: PipelineOperation,
): Promise<SessionView> {
  switch (kind) {
    case 'document':
      return { kind, view: await sendToDocument(id, revision, op) }
    case 'workflow':
      return { kind, view: await sendToWorkflow(id, revision, op) }
    case 'recipe':
      return { kind, view: await sendToRecipe(id, revision, op) }
  }
}

async function fetchLatest({
  kind,
  confirmed: { id },
}: PipelineSession): Promise<SessionView> {
  switch (kind) {
    case 'document':
      return { kind, view: await getDocument(id) }
    case 'workflow':
      return { kind, view: await getWorkflow(id) }
    case 'recipe':
      return { kind, view: await getRecipe(id) }
  }
}

/**
 * Takes a newer state from the server and makes the waiting operations again on
 * top of it, dropping any that no longer apply and saying so.
 */
function rebase(update: SessionView): void {
  const store = usePipelineStore.getState()
  const session = store.sessions[update.view.id]
  if (!session) return
  const { pending, dropped } = replayPending(
    replayBaseOf(update),
    session.pending,
  )
  store.rebaseSession(
    update,
    pending,
    dropped > 0 ? DROPPED_EDITS_MESSAGE : undefined,
  )
}

type Recovery = 'retry' | 'stop'

/**
 * Sorts out an operation the server refused. If the server's pipeline has
 * moved on since the operation was made, it was made on out-of-date state (a
 * change from another tab landed first), so the waiting operations are made
 * again on top of the new state and sending carries on. Otherwise the server
 * meant it: the waiting operations are dropped and the reason stays on screen.
 */
async function recover(
  session: PipelineSession,
  sentRevision: number,
  error: unknown,
): Promise<Recovery> {
  const id = session.confirmed.id
  let latest: SessionView
  try {
    latest = await fetchLatest(session)
  } catch {
    usePipelineStore
      .getState()
      .failSession(id, errorMessage(error, SAVE_FAILED))
    return 'stop'
  }
  if (latest.view.revision > sentRevision) {
    rebase(latest)
    return 'retry'
  }
  const store = usePipelineStore.getState()
  store.failSession(id, errorMessage(error, SAVE_FAILED))
  confirm(latest, true)
  return 'stop'
}

function confirm(update: SessionView, reset: boolean): void {
  const store = usePipelineStore.getState()
  switch (update.kind) {
    case 'document':
      store.confirmDocument(update.view, reset)
      return
    case 'workflow':
      store.confirmWorkflow(update.view, reset)
      return
    case 'recipe':
      store.confirmRecipe(update.view, reset)
  }
}

async function drain(id: string): Promise<void> {
  try {
    for (;;) {
      const session = usePipelineStore.getState().sessions[id]
      const head = session?.pending[0]
      if (!session || !head) return
      usePipelineStore.getState().setSyncing(id, true)
      const sentRevision = session.confirmed.revision
      try {
        const update = await send(session, head.op)
        usePipelineStore.getState().settleOperation(update)
      } catch (error) {
        if ((await recover(session, sentRevision, error)) === 'stop') return
      }
    }
  } finally {
    running.delete(id)
    usePipelineStore.getState().setSyncing(id, false)
  }
}

/** Sends the pipeline's waiting operations to the server, one at a time, in order. */
function pump(id: string): Promise<void> {
  const active = running.get(id)
  if (active) return active
  const started = drain(id)
  running.set(id, started)
  return started
}

/** Resolves once every edit made so far has been sent, so what the server holds is what the editor shows. */
export function settlePipeline(id: string): Promise<void> {
  return running.get(id) ?? Promise.resolve()
}

/** Reads a document from the server into the editor, unless it is already there. */
export async function loadDocument(id: string): Promise<void> {
  if (usePipelineStore.getState().sessions[id]) return
  const view = await getDocument(id)
  usePipelineStore.getState().confirmDocument(view, false)
}

/** Reads a workflow from the server into the editor, unless it is already there. */
export async function loadWorkflow(id: string): Promise<void> {
  if (usePipelineStore.getState().sessions[id]) return
  const view = await getWorkflow(id)
  usePipelineStore.getState().confirmWorkflow(view, false)
}

/** Reads the person's recipe of a LUT from the server into the editor, unless it is already there. */
export async function loadRecipe(lutId: string): Promise<void> {
  if (usePipelineStore.getState().sessions[lutId]) return
  const view = await getRecipe(lutId)
  usePipelineStore.getState().confirmRecipe(view, false)
}

/** LUTs were deleted: lets go of each open recipe whose LUT has gone. Nothing is asked when no recipe is open. */
export async function forgetGoneRecipes(): Promise<void> {
  const { sessions, forgetPipeline } = usePipelineStore.getState()
  for (const [id, session] of Object.entries(sessions)) {
    if (session?.kind !== 'recipe') continue
    try {
      await getRecipe(id)
    } catch (error) {
      if (error instanceof ORPCError && error.code === NOT_FOUND) {
        forgetPipeline(id)
      }
    }
  }
}

function queueChange(
  id: string,
  change: WorkflowChange,
  check: (session: PipelineSession) => void,
): Promise<void> {
  const store = usePipelineStore.getState()
  const session = store.sessions[id]
  if (!session) return Promise.resolve()
  try {
    check(session)
  } catch (error) {
    if (!(error instanceof InvalidChangeError)) throw error
    store.setSessionError(id, error.message)
    return Promise.resolve()
  }
  store.queueOperation(id, { kind: 'change', change })
  return pump(id)
}

/**
 * Makes one change to the steps of a document, a workflow or a recipe, which take
 * the same changes. It shows at once and is sent after the changes before it; the
 * returned promise settles when the queue is empty.
 */
export function applyEdit(id: string, change: DocumentChange): Promise<void> {
  return queueChange(id, change, (session) => {
    if (session.kind === 'document') {
      applyChange(shownPipeline(session), change)
      return
    }
    if (session.kind === 'recipe') {
      applyRecipeChange(shownPipeline(session), change)
      return
    }
    applyWorkflowChange(shownWorkflow(session), change)
  })
}

/** Makes one change to a workflow, including those only it has (its inputs and Output settings); it shows at once and is sent in order. */
export function applyWorkflowEdit(
  id: string,
  change: WorkflowChange,
): Promise<void> {
  return queueChange(id, change, (session) => {
    if (session.kind !== 'workflow') {
      throw new InvalidChangeError('That is not a workflow.')
    }
    applyWorkflowChange(shownWorkflow(session), change)
  })
}

export function undoEdit(id: string): Promise<void> {
  const store = usePipelineStore.getState()
  const session = store.sessions[id]
  if (!session || !canUndoNow(session)) return Promise.resolve()
  store.queueOperation(id, { kind: 'undo' })
  return pump(id)
}

export function redoEdit(id: string): Promise<void> {
  const store = usePipelineStore.getState()
  const session = store.sessions[id]
  if (!session || !canRedoNow(session)) return Promise.resolve()
  store.queueOperation(id, { kind: 'redo' })
  return pump(id)
}

/** What another tab says a pipeline is now. */
export type RemoteVersion = { revision: number; updatedAt: string }

/** Whether `remote` is a state the editor has not seen: a later revision, or the same one renamed since. */
export function isNewer(remote: RemoteVersion, held: RemoteVersion): boolean {
  if (remote.revision !== held.revision) return remote.revision > held.revision
  return remote.updatedAt > held.updatedAt
}

/**
 * Brings an open document, workflow or recipe up to date after another tab changed it.
 * Edits made here that are still on their way finish first (the server settles
 * which came first); then, if the server's version is still newer than the
 * editor's, it is read and shown. With no `remote` the server is asked whatever
 * it holds, as when a connection returns and nothing is known of what was
 * missed. One that is not open here is left alone: it is read fresh when it is
 * opened.
 */
export async function reconcilePipeline(
  id: string,
  remote?: RemoteVersion,
): Promise<void> {
  for (;;) {
    await settlePipeline(id)
    const held = usePipelineStore.getState().sessions[id]
    if (!held || (remote && !isNewer(remote, held.confirmed))) return
    const latest = await fetchLatest(held)
    const now = usePipelineStore.getState().sessions[id]
    if (!now) return
    if (running.has(id)) continue
    nameAgain(latest)
    if (isNewer(latest.view, now.confirmed)) rebase(latest)
    return
  }
}

function nameAgain(update: SessionView): void {
  const { renameUsed } = usePipelineStore.getState()
  for (const item of usedIn(update)) renameUsed(item)
}

/**
 * Documents or workflows were renamed elsewhere: reads again what the layers
 * of everything open call them. Nothing is asked when nothing open uses one.
 */
export async function refreshUsedNames(kind: NamedItem['kind']): Promise<void> {
  const { sessions } = usePipelineStore.getState()
  for (const session of Object.values(sessions)) {
    if (session === undefined) continue
    if (!usedBySession(session).some((item) => item.kind === kind)) continue
    try {
      nameAgain(await fetchLatest(session))
    } catch {
      // The names stay as they were until the next change or reconnection.
    }
  }
}
