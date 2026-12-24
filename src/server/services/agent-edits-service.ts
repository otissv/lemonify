import { z } from 'zod'

import type { DocumentView } from '@/features/documents/document'
import { DocumentNameSchema } from '@/features/documents/document'
import { childSteps } from '@/features/pipeline/pipeline-tree'
import type { Pipeline } from '@/features/pipeline/pipeline'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import type { Actor } from '../domain/actor.ts'
import type { IdGenerator } from '../domain/clock.ts'
import { AppError, isAppError } from '../errors.ts'
import { checkedInput } from './checked-input.ts'
import type { DocumentService } from './document-service.ts'
import type { WorkflowService } from './workflow-service.ts'

/** The most changes one call makes, each an entry of its own in the Edit history. */
export const MOST_CHANGES = 50
export const MOST_UNDOS = 50

const BAD_EDIT = 'Say what to edit and the changes to make.'
const BAD_UNDO = 'Say what to undo, and how many edits.'
const BAD_NAME = 'Say what to rename, and its new name.'

export const EDITED_KINDS = ['document', 'workflow'] as const

const itemSchema = z.strictObject({
  kind: z.enum(EDITED_KINDS),
  id: z.string().min(1),
})

const editsSchema = itemSchema.extend({
  /** Refused when the item was changed since this revision; the latest when left out. */
  revision: z.number().int().nonnegative().optional(),
  changes: z
    .array(z.unknown())
    .min(1, 'Give at least one change.')
    .max(MOST_CHANGES, `Give at most ${MOST_CHANGES} changes at a time.`),
})

const undoSchema = itemSchema.extend({
  direction: z.enum(['undo', 'redo']),
  times: z.number().int().min(1).max(MOST_UNDOS).default(1),
})

const renameSchema = itemSchema.extend({ name: DocumentNameSchema })

type View = Pick<
  DocumentView | WorkflowView,
  'id' | 'name' | 'revision' | 'detailsRevision' | 'canUndo' | 'canRedo'
> & { pipeline: Pipeline }

/** Where an item is after an agent changed it. */
export type EditedItem = {
  id: string
  name: string
  revision: number
  canUndo: boolean
  canRedo: boolean
  /** How many changes, undos or redos were made. */
  made: number
  /** The ids given to steps that came without one, in order. */
  newStepIds?: string[]
}

type Editor = {
  get(actor: Actor, id: string): Promise<View>
  edit(actor: Actor, id: string, input: unknown): Promise<View>
  undoEdit(actor: Actor, id: string, input: unknown): Promise<View>
  redoEdit(actor: Actor, id: string, input: unknown): Promise<View>
  update(
    actor: Actor,
    id: string,
    input: unknown,
  ): Promise<{ id: string; name: string }>
}

type AgentEditsServiceDependencies = {
  documents: DocumentService
  workflows: WorkflowService
  ids: IdGenerator
}

type Fields = Record<string, unknown>

function isFields(value: unknown): value is Fields {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function editedItem(view: View, made: number): EditedItem {
  const { id, name, revision, canUndo, canRedo } = view
  return { id, name, revision, canUndo, canRedo, made }
}

/**
 * Edits by agents, which make several changes in one call and undo several at
 * once (decision 18 of the API design). Each change goes through the same
 * service as a person's, one after the other, so each can be undone alone.
 */
export class AgentEditsService {
  readonly #deps: AgentEditsServiceDependencies

  constructor(deps: AgentEditsServiceDependencies) {
    this.#deps = deps
  }

  /** Makes the changes in order. One that is refused stops there, and the refusal says which it was and what was made before it. */
  async edit(actor: Actor, input: unknown): Promise<EditedItem> {
    const asked = checkedInput(editsSchema, input, BAD_EDIT)
    const { id, changes } = asked
    const editor = this.#editorOf(asked.kind)
    let view = await editor.get(actor, id)
    let revision = asked.revision ?? view.revision
    const newStepIds: string[] = []
    for (const [index, given] of changes.entries()) {
      const change = this.#completed(given, view.pipeline, newStepIds)
      try {
        view = await editor.edit(actor, id, { revision, change })
      } catch (error) {
        throw refusedAt(error, index, changes.length, revision)
      }
      ;({ revision } = view)
    }
    const edited = editedItem(view, changes.length)
    return newStepIds.length === 0 ? edited : { ...edited, newStepIds }
  }

  /** Undoes or redoes up to `times` edits, as many as there are; refused when there is none. */
  async undo(actor: Actor, input: unknown): Promise<EditedItem> {
    const asked = checkedInput(undoSchema, input, BAD_UNDO)
    const { id, direction, times } = asked
    const editor = this.#editorOf(asked.kind)
    const [step, canGoOn] =
      direction === 'undo'
        ? (['undoEdit', 'canUndo'] as const)
        : (['redoEdit', 'canRedo'] as const)
    let view = await editor.get(actor, id)
    let made = 0
    do {
      view = await editor[step](actor, id, { revision: view.revision })
      made += 1
    } while (made < times && view[canGoOn])
    return editedItem(view, made)
  }

  async rename(
    actor: Actor,
    input: unknown,
  ): Promise<{ id: string; name: string }> {
    const { kind, id, name } = checkedInput(renameSchema, input, BAD_NAME)
    const editor = this.#editorOf(kind)
    const { detailsRevision } = await editor.get(actor, id)
    const renamed = await editor.update(actor, id, { detailsRevision, name })
    return { id: renamed.id, name: renamed.name }
  }

  #editorOf(kind: (typeof EDITED_KINDS)[number]): Editor {
    const { documents, workflows } = this.#deps
    return kind === 'document' ? documents : workflows
  }

  /** The change with what an agent may leave out: the ids of new steps, and a place at the end of the list. */
  #completed(given: unknown, pipeline: Pipeline, made: string[]): unknown {
    if (!isFields(given)) return given
    if (given.type === 'group-steps') {
      return { ...given, group: this.#withIds(given.group, made) }
    }
    if (given.type !== 'add-step') return given
    const { parentId } = given
    const list = childSteps(
      pipeline,
      typeof parentId === 'string' ? parentId : undefined,
    )
    return {
      index: list?.length ?? 0,
      ...given,
      step: this.#withIds(given.step, made),
    }
  }

  #withIds(step: unknown, made: string[]): unknown {
    if (!isFields(step)) return step
    let own: Fields = step
    if (step.id === undefined) {
      const id = this.#deps.ids.next()
      made.push(id)
      own = { ...step, id }
    }
    if (!Array.isArray(step.steps)) return own
    const steps: unknown[] = []
    for (const child of step.steps) steps.push(this.#withIds(child, made))
    return { ...own, steps }
  }
}

/** The same refusal, saying which change it was about when there were several. */
function refusedAt(
  error: unknown,
  index: number,
  count: number,
  revision: number,
): unknown {
  if (!isAppError(error) || count === 1) return error
  const before =
    index === 0
      ? 'No change was made.'
      : `The ${index} before it ${index === 1 ? 'was' : 'were'} made; the revision is now ${revision}.`
  return new AppError(
    error.kind,
    `Change ${index + 1} of ${count} was refused: ${error.message} ${before}`,
    { cause: error, code: error.code, field: error.field },
  )
}
