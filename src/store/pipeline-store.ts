import { create } from 'zustand'

import type { DocumentView } from '@/features/documents/document'
import type { AiRun } from '@/features/documents/document-render'
import type { ListRow } from '@/features/lists/row-lists'
import {
  newSession,
  shownPipeline,
  usedBySession,
  withConfirmed,
  withDetails,
  withUsed,
} from '@/features/pipeline/pipeline-session'
import { isSameItem, withNames } from '@/features/pipeline/named-item'
import type { NamedItem } from '@/features/pipeline/named-item'
import type {
  DocumentSession,
  PendingOperation,
  PipelineOperation,
  PipelineSession,
  SessionView,
  WorkflowSession,
} from '@/features/pipeline/pipeline-session'
import type { RecipeView } from '@/features/luts/recipe-view'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { WorkflowView } from '@/features/workflows/workflow-view'

type Keyed<T> = Readonly<Record<string, T | undefined>>

interface PipelineStateData {
  /** Every document, workflow and recipe open in this tab, by id (a recipe by its LUT's); all have steps and an Edit history and are held, edited and synced the same way. */
  sessions: Keyed<PipelineSession>
  /** The AI step running for each pipeline. */
  aiRuns: Keyed<AiRun>
  nextOperationId: number
}

interface PipelineStateActions {
  /** Replaces what the server confirmed; waiting operations are dropped when `reset`. */
  confirmDocument: (view: DocumentView, reset: boolean) => void
  confirmWorkflow: (view: WorkflowView, reset: boolean) => void
  confirmRecipe: (view: RecipeView, reset: boolean) => void
  /** Takes a newer state from the server and keeps `pending`, the waiting operations made again on top of it. */
  rebaseSession: (
    update: SessionView,
    pending: ReadonlyArray<PendingOperation>,
    error: string | undefined,
  ) => void
  /** A document's name or place was saved. */
  saveDetails: (saved: Omit<ListRow, 'revision'>) => void
  /** Names something a layer about to be added to `id` uses, before the server does. */
  nameUsed: (id: string, item: NamedItem) => void
  /** A document or workflow has another name now, in everything open that uses it. */
  renameUsed: (item: NamedItem) => void
  queueOperation: (id: string, op: PipelineOperation) => void
  /** The server accepted the first waiting operation. */
  settleOperation: (update: SessionView) => void
  setSyncing: (id: string, syncing: boolean) => void
  failSession: (id: string, error: string) => void
  setSessionError: (id: string, error: string) => void
  clearSessionError: (id: string) => void
  setAiRun: (id: string, run: AiRun | undefined) => void
  /** Drops the session and what is known of its AI run. */
  forgetPipeline: (id: string) => void
}

export type PipelineState = PipelineStateData & PipelineStateActions

export const INITIAL_PIPELINE_STATE: Readonly<PipelineStateData> = {
  sessions: {},
  aiRuns: {},
  nextOperationId: 1,
}

/** The pipeline on screen for a document or workflow, or undefined until it has loaded. */
export function currentPipeline(
  state: Pick<PipelineStateData, 'sessions'>,
  id: string,
): Pipeline | undefined {
  const session = state.sessions[id]
  return session ? shownPipeline(session) : undefined
}

/** The session of a document, or undefined when it is not open or is something else. */
export function documentSession(
  state: Pick<PipelineStateData, 'sessions'>,
  id: string,
): DocumentSession | undefined {
  const session = state.sessions[id]
  return session?.kind === 'document' ? session : undefined
}

/** The session of a workflow, or undefined when it is not open or is something else. */
export function workflowSession(
  state: Pick<PipelineStateData, 'sessions'>,
  id: string,
): WorkflowSession | undefined {
  const session = state.sessions[id]
  return session?.kind === 'workflow' ? session : undefined
}

function withSession(
  sessions: PipelineStateData['sessions'],
  id: string,
  update: (session: PipelineSession) => PipelineSession,
): Pick<PipelineStateData, 'sessions'> | Record<string, never> {
  const session = sessions[id]
  if (!session) return {}
  return { sessions: { ...sessions, [id]: update(session) } }
}

function without<T>(
  record: Keyed<T>,
  id: string,
): Record<string, T | undefined> {
  const { [id]: _removed, ...rest } = record
  return rest
}

function confirmed(
  sessions: PipelineStateData['sessions'],
  update: SessionView,
  reset: boolean,
): Pick<PipelineStateData, 'sessions'> {
  const { id } = update.view
  const held = sessions[id]
  const session =
    held === undefined
      ? newSession(update, { pending: [], syncing: false })
      : withConfirmed(held, update, {
          pending: reset ? [] : held.pending,
          syncing: false,
        })
  return { sessions: { ...sessions, [id]: session } }
}

/** The later of two ISO 8601 times. */
function laterTime(held: string, arrived: string): string {
  if (arrived > held) return arrived
  return held
}

/**
 * The documents and workflows open in this tab; what is drawn of them is not here.
 * A document and a workflow are the same thing to this store: a pipeline whose
 * edits are queued, confirmed by the server and undone from its Edit history.
 */
export const usePipelineStore = create<PipelineState>()((set) => ({
  ...INITIAL_PIPELINE_STATE,
  confirmDocument: (view, reset) => {
    set(({ sessions }) =>
      confirmed(sessions, { kind: 'document', view }, reset),
    )
  },
  confirmWorkflow: (view, reset) => {
    set(({ sessions }) =>
      confirmed(sessions, { kind: 'workflow', view }, reset),
    )
  },
  confirmRecipe: (view, reset) => {
    set(({ sessions }) => confirmed(sessions, { kind: 'recipe', view }, reset))
  },
  rebaseSession: (update, pending, error) => {
    set(({ sessions }) =>
      withSession(sessions, update.view.id, (session) =>
        withConfirmed(session, update, { pending, error }),
      ),
    )
  },
  saveDetails: ({ id, name, detailsRevision, updatedAt }) => {
    set(({ sessions }) =>
      withSession(sessions, id, (session) => {
        if (session.kind === 'recipe') return session
        const { confirmed: held } = session
        if (held.detailsRevision > detailsRevision) return session
        return withDetails(session, {
          name,
          detailsRevision,
          updatedAt: laterTime(held.updatedAt, updatedAt),
        })
      }),
    )
  },
  nameUsed: (id, item) => {
    set(({ sessions }) =>
      withSession(sessions, id, (session) =>
        withUsed(session, withNames([item], usedBySession(session))),
      ),
    )
  },
  renameUsed: (item) => {
    set(({ sessions }) => {
      const renamed = { ...sessions }
      for (const [id, session] of Object.entries(sessions)) {
        if (session === undefined) continue
        const names = usedBySession(session)
        if (!names.some((used) => isSameItem(used, item))) continue
        renamed[id] = withUsed(session, withNames([item], names))
      }
      return { sessions: renamed }
    })
  },
  queueOperation: (id, op) => {
    set(({ sessions, nextOperationId }) => ({
      ...withSession(sessions, id, (session) => ({
        ...session,
        error: undefined,
        pending: [...session.pending, { id: nextOperationId, op }],
      })),
      nextOperationId: nextOperationId + 1,
    }))
  },
  settleOperation: (update) => {
    set(({ sessions }) =>
      withSession(sessions, update.view.id, (session) =>
        withConfirmed(session, update, { pending: session.pending.slice(1) }),
      ),
    )
  },
  setSyncing: (id, syncing) => {
    set(({ sessions }) =>
      withSession(sessions, id, (session) => ({ ...session, syncing })),
    )
  },
  failSession: (id, error) => {
    set(({ sessions }) =>
      withSession(sessions, id, (session) => ({
        ...session,
        pending: [],
        syncing: false,
        error,
      })),
    )
  },
  setSessionError: (id, error) => {
    set(({ sessions }) =>
      withSession(sessions, id, (session) => ({ ...session, error })),
    )
  },
  clearSessionError: (id) => {
    set(({ sessions }) =>
      withSession(sessions, id, (session) => ({
        ...session,
        error: undefined,
      })),
    )
  },
  setAiRun: (id, run) => {
    set(({ aiRuns }) => ({ aiRuns: { ...aiRuns, [id]: run } }))
  },
  forgetPipeline: (id) => {
    set((state) => ({
      sessions: without(state.sessions, id),
      aiRuns: without(state.aiRuns, id),
    }))
  },
}))
