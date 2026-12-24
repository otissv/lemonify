import { z } from 'zod'

import { DELETED_KINDS } from '@/features/activity/activity'
import type { DeletedKind } from '@/features/activity/activity'

import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import { ConflictError, isAppError } from '../errors.ts'
import { checkedInput } from './checked-input.ts'
import { recordDeletion } from './deletion-activity.ts'
import type { DocumentService } from './document-service.ts'
import type { LutService } from './lut-service.ts'
import type { ResultService } from './result-service.ts'
import type { SourceService } from './source-service.ts'
import type { WorkflowService } from './workflow-service.ts'

/** The most things one call deletes: no more than a person can read before they say yes. */
export const MOST_DELETED = 50

const BAD_DELETION = 'Say what to delete: its kind and its ids.'

const deletionSchema = z.strictObject({
  kind: z.enum(DELETED_KINDS),
  ids: z
    .array(z.string().min(1))
    .min(1, 'Name at least one thing to delete.')
    .max(MOST_DELETED, `Delete at most ${MOST_DELETED} things at a time.`)
    .transform((ids) => [...new Set(ids)]),
})

export type NamedDeletion = {
  kind: DeletedKind
  items: Array<{ id: string; name: string }>
}

export type DeletionReport = {
  deleted: string[]
  refused: Array<{ id: string; reason: string }>
}

type Deletable = {
  nameOf(actor: Actor, id: string): Promise<string>
  remove(actor: Actor, id: string): Promise<void>
}

type AgentDeletionsServiceDependencies = {
  documents: Pick<DocumentService, 'get' | 'delete'>
  workflows: Pick<WorkflowService, 'get' | 'delete' | 'getRun' | 'deleteRun'>
  images: Pick<SourceService, 'get' | 'delete'>
  luts: Pick<LutService, 'get' | 'delete'>
  results: Pick<ResultService, 'get' | 'delete'>
  /** Remembers when many were deleted at once. */
  activity: ActivityRecorder
}

/** Fails with the reason when a delete of one thing left it. */
function requireDeleted({
  refusals,
}: {
  refusals: ReadonlyArray<{ reason: string }>
}): void {
  const [refusal] = refusals
  if (refusal !== undefined) throw new ConflictError(refusal.reason)
}

/**
 * Deletes what an agent names, once its person has agreed (decision 18 of the
 * API design). `named` says what would go, in the words the person is asked
 * with; each thing is deleted by the service that keeps it, under its rules.
 */
export class AgentDeletionsService {
  readonly #kinds: Record<DeletedKind, Deletable>
  readonly #activity: ActivityRecorder

  constructor(deps: AgentDeletionsServiceDependencies) {
    const { documents, workflows, images, luts, results } = deps
    this.#activity = deps.activity
    this.#kinds = {
      document: {
        nameOf: async (actor, id) => (await documents.get(actor, id)).name,
        remove: (actor, id) => documents.delete(actor, id),
      },
      workflow: {
        nameOf: async (actor, id) => (await workflows.get(actor, id)).name,
        remove: (actor, id) => workflows.delete(actor, id),
      },
      run: {
        async nameOf(actor, id) {
          const { number, workflowId } = await workflows.getRun(actor, id)
          if (workflowId === null) return `run ${number} of a deleted workflow`
          const { name } = await workflows.get(actor, workflowId)
          return `run ${number} of ${name}`
        },
        remove: (actor, id) => workflows.deleteRun(actor, id),
      },
      image: {
        nameOf: async (actor, id) => (await images.get(actor, id)).fileName,
        remove: async (actor, id) =>
          requireDeleted(await images.delete(actor, { ids: [id] })),
      },
      lut: {
        nameOf: async (actor, id) => (await luts.get(actor, id)).name,
        remove: async (actor, id) =>
          requireDeleted(await luts.delete(actor, { ids: [id] })),
      },
      result: {
        nameOf: async (actor, id) => (await results.get(actor, id)).fileName,
        remove: (actor, id) => results.delete(actor, id),
      },
    }
  }

  /** What would be deleted, by name. Refused when one of them does not exist, so nobody agrees to less than is there. */
  async named(actor: Actor, input: unknown): Promise<NamedDeletion> {
    const { kind, ids } = checkedInput(deletionSchema, input, BAD_DELETION)
    const items: NamedDeletion['items'] = []
    for (const id of ids) {
      items.push({ id, name: await this.#kinds[kind].nameOf(actor, id) })
    }
    return { kind, items }
  }

  /** Deletes each that can be, and says why each other one was left. */
  async delete(actor: Actor, input: unknown): Promise<DeletionReport> {
    const { kind, ids } = checkedInput(deletionSchema, input, BAD_DELETION)
    const report: DeletionReport = { deleted: [], refused: [] }
    try {
      for (const id of ids) {
        try {
          await this.#kinds[kind].remove(actor, id)
          report.deleted.push(id)
        } catch (error) {
          if (!isAppError(error)) throw error
          report.refused.push({ id, reason: error.message })
        }
      }
    } finally {
      const { deleted } = report
      await recordDeletion(this.#activity, actor.userId, kind, deleted)
    }
    return report
  }
}
