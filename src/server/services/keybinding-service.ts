import { z } from 'zod'

import { actionById } from '@/features/keybindings/actions'
import { DEFAULT_KEYBINDINGS } from '@/features/keybindings/defaults'
import {
  KEYBINDINGS_VERSION,
  bindingConflicts,
  keybindingsChangeShape,
  keybindingsFileSchema,
} from '@/features/keybindings/keybindings-file'
import type { KeybindingsFile } from '@/features/keybindings/keybindings-file'
import {
  NO_OVERRIDES,
  keybindingsView,
} from '@/features/keybindings/keybindings-view'
import type { KeybindingsView } from '@/features/keybindings/keybindings-view'

import type { KeybindingDao, KeybindingRecord } from '../dao/keybinding-dao.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock } from '../domain/clock.ts'
import type { Actor } from '../domain/actor.ts'
import { ConflictError, ValidationError } from '../errors.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'

type KeybindingServiceDependencies = {
  keybindings: KeybindingDao
  clock: Clock
  /** Tells the person's open tabs that their keys changed. */
  changes: ChangePublisher
}

const OUT_OF_DATE =
  'Your keyboard shortcuts were changed somewhere else. Look at them again, then make your change.'
const NOT_VALID = 'The key bindings are not valid.'

/** The file is checked by its own schema, which says better what is wrong in it. */
const changeSchema = keybindingsChangeShape.extend({ overrides: z.unknown() })

function unknownAction(actionId: string): ValidationError {
  return new ValidationError(`There is no action "${actionId}".`, {
    code: 'unknown_action',
    field: 'overrides.bindings',
  })
}

function refusal(error: z.ZodError): ValidationError {
  const [issue] = error.issues
  if (issue === undefined) {
    return new ValidationError(NOT_VALID, { cause: error })
  }
  const where = issue.path.slice(1).join(' ')
  if (issue.code === 'invalid_key') return unknownAction(where)
  return new ValidationError(
    where === '' ? issue.message : `${where}: ${issue.message}`,
    { cause: error, field: ['overrides', ...issue.path].map(String).join('.') },
  )
}

function revisionOf(record: KeybindingRecord | null): string | null {
  return record?.updatedAt ?? null
}

/** Now, or just after the last change when that is not before now, so no two changes have the same time. */
function changeTime(clock: Clock, last: string | null): string {
  const now = isoNow(clock)
  if (last === null || last < now) return now
  return new Date(Date.parse(last) + 1).toISOString()
}

function sameKeys(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((binding) => b.includes(binding))
}

function labelOf(id: string): string {
  return actionById(id)?.label ?? id
}

/**
 * The keys each User has changed from the defaults, kept on the server so they
 * follow the User to every browser and to the command line. The defaults come
 * from `default-bindings.json`; only differences are stored, so a default that
 * changes later reaches everyone who did not change that action.
 */
export class KeybindingService {
  readonly #deps: KeybindingServiceDependencies
  /** The change each User has waiting or running, so two changes to one User's keys (two tabs) never read the same starting point and lose one. */
  readonly #queues = new Map<string, Promise<void>>()

  constructor(deps: KeybindingServiceDependencies) {
    this.#deps = deps
  }

  async get(actor: Actor): Promise<KeybindingsView> {
    const record = await this.#deps.keybindings.findByOwner(actor.userId)
    return keybindingsView(
      record?.overrides ?? NO_OVERRIDES,
      record?.updatedAt ?? null,
    )
  }

  /**
   * Replaces everything the User changed, as one file that is checked as a
   * whole. The input names the revision (`updatedAt`) it was made on, and is
   * refused when the keys were saved again since.
   */
  save(actor: Actor, input: unknown): Promise<KeybindingsView> {
    return this.#inTurn(actor, async () => {
      const change = changeSchema.safeParse(input)
      if (!change.success) {
        throw new ValidationError(NOT_VALID, { cause: change.error })
      }
      const { revision, overrides } = change.data
      const record = await this.#deps.keybindings.findByOwner(actor.userId)
      if (revisionOf(record) !== revision) throw outOfDate()
      return this.#saveNow(actor, overrides, revision)
    })
  }

  /** Gives one action these keys; an empty list leaves it with none. */
  set(
    actor: Actor,
    actionId: string,
    bindings: string[],
  ): Promise<KeybindingsView> {
    return this.#inTurn(actor, async () => {
      const { overrides, updatedAt } = await this.get(actor)
      return this.#saveNow(
        actor,
        {
          version: KEYBINDINGS_VERSION,
          bindings: { ...overrides.bindings, [actionId]: bindings },
        },
        updatedAt,
      )
    })
  }

  /** Puts one action back to its default keys, or every action when none is named. */
  reset(actor: Actor, actionId?: string): Promise<KeybindingsView> {
    return this.#inTurn(actor, async () => {
      const { overrides, updatedAt } = await this.get(actor)
      if (actionId === undefined) {
        return this.#store(actor, NO_OVERRIDES, updatedAt)
      }
      if (actionById(actionId) === undefined) throw unknownAction(actionId)
      const { [actionId]: _removed, ...rest } = overrides.bindings
      return this.#store(
        actor,
        { version: KEYBINDINGS_VERSION, bindings: rest },
        updatedAt,
      )
    })
  }

  #inTurn<T>(actor: Actor, task: () => Promise<T>): Promise<T> {
    const previous = this.#queues.get(actor.userId) ?? Promise.resolve()
    const result = previous.then(task)
    const tail = result.then(
      () => undefined,
      () => undefined,
    )
    this.#queues.set(actor.userId, tail)
    void tail.then(() => {
      if (this.#queues.get(actor.userId) === tail) {
        this.#queues.delete(actor.userId)
      }
    })
    return result
  }

  async #saveNow(
    actor: Actor,
    input: unknown,
    revision: string | null,
  ): Promise<KeybindingsView> {
    const parsed = keybindingsFileSchema.safeParse(input)
    if (!parsed.success) throw refusal(parsed.error)
    const overrides = withoutDefaults(parsed.data)
    this.#refuseConflicts(overrides)
    return this.#store(actor, overrides, revision)
  }

  #refuseConflicts(overrides: KeybindingsFile): void {
    const [conflict] = bindingConflicts(DEFAULT_KEYBINDINGS, overrides)
    if (conflict === undefined) return
    const names = conflict.actionIds.map(labelOf).join(' and ')
    throw new ConflictError(
      `"${conflict.binding}" would belong to ${names}. Give it up from one of them first.`,
      { code: 'key_in_use', field: 'overrides.bindings' },
    )
  }

  async #store(
    actor: Actor,
    overrides: KeybindingsFile,
    revision: string | null,
  ): Promise<KeybindingsView> {
    const { keybindings, clock, changes } = this.#deps
    if (Object.keys(overrides.bindings).length === 0) {
      if (!(await keybindings.deleteByOwner(actor.userId, revision))) {
        throw outOfDate()
      }
      changes.publish(actor.userId, { type: 'keybindings.changed' })
      return keybindingsView(NO_OVERRIDES, null)
    }
    const updatedAt = changeTime(clock, revision)
    const saved = await keybindings.save(
      { ownerId: actor.userId, overrides, updatedAt },
      revision,
    )
    if (!saved) throw outOfDate()
    changes.publish(actor.userId, { type: 'keybindings.changed' })
    return keybindingsView(overrides, updatedAt)
  }
}

function outOfDate(): ConflictError {
  return new ConflictError(OUT_OF_DATE, {
    code: 'out_of_date',
    field: 'revision',
  })
}

function withoutDefaults(file: KeybindingsFile): KeybindingsFile {
  const bindings: Record<string, string[]> = {}
  for (const [id, list] of Object.entries(file.bindings)) {
    const fallback = DEFAULT_KEYBINDINGS.bindings[id] ?? []
    if (!sameKeys(list, fallback)) bindings[id] = list
  }
  return { version: KEYBINDINGS_VERSION, bindings }
}
