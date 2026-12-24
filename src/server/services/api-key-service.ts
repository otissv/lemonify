import { ActivityAction } from '@/features/activity/activity'
import { newApiKeySchema } from '@/features/api-keys/api-key'
import type { ApiKeyView, MadeApiKey } from '@/features/api-keys/api-key'

import type { ApiKeyDao, ApiKeyRecord } from '../dao/api-key-dao.ts'
import type { UserDao } from '../dao/user-dao.ts'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import type { KeyHolder, KeyReader } from '../domain/key-holder.ts'
import { LimitError, NotFoundError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { createToken, hashOfToken, isToken } from './api-key-token.ts'
import { checkedInput } from './checked-input.ts'

/** How many keys one person may have at once. */
export const MOST_KEYS = 20
/** When a key was last used is written down no more often than this, so using it does not write to the database each time. */
const USE_NOTED_EVERY_MS = 60_000

const NOT_VALID = 'That key is not valid.'
const MISSING = 'That key does not exist.'
const TOO_MANY = `You have ${MOST_KEYS} keys, the most one person may have. Cancel one first.`

type ApiKeyServiceDependencies = {
  keys: ApiKeyDao
  users: Pick<UserDao, 'findById'>
  clock: Clock
  ids: IdGenerator
  /** Tells the person's open tabs that their keys changed. */
  changes: ChangePublisher
  activity: ActivityRecorder
  logger: Logger
}

/** What is remembered of a key when it is gone. */
function factsOf({
  id,
  name,
  access,
}: ApiKeyRecord): Pick<ApiKeyRecord, 'id' | 'name' | 'access'> {
  return { id, name, access }
}

function viewOf(record: ApiKeyRecord): ApiKeyView {
  const { id, name, access, start, createdAt, lastUsedAt } = record
  return { id, name, access, start, createdAt, lastUsedAt }
}

/**
 * The API keys other apps and scripts sign in with (decision 22 of the API
 * design). A key acts for the person who made it. It is given once, when it
 * is made; only its hash is kept.
 */
export class ApiKeyService implements KeyReader {
  readonly #deps: ApiKeyServiceDependencies

  constructor(deps: ApiKeyServiceDependencies) {
    this.#deps = deps
  }

  async create({ userId }: Actor, input: unknown): Promise<MadeApiKey> {
    const { name, access } = checkedInput(newApiKeySchema, input, NOT_VALID)
    const { keys, clock, ids, changes, activity } = this.#deps
    const { token, tokenHash, start } = createToken()
    const record: ApiKeyRecord = {
      id: ids.next(),
      ownerId: userId,
      name,
      access,
      tokenHash,
      start,
      createdAt: isoNow(clock),
      lastUsedAt: null,
    }
    if (!(await keys.insert(record, MOST_KEYS))) throw new LimitError(TOO_MANY)
    changes.publish(userId, { type: 'api-keys.changed' })
    await activity.record(userId, {
      action: ActivityAction.ApiKeyMade,
      ...factsOf(record),
    })
    return { ...viewOf(record), token }
  }

  /** The person's keys, newest first. */
  async list({ userId }: Actor): Promise<ApiKeyView[]> {
    return (await this.#deps.keys.listByOwner(userId)).map(viewOf)
  }

  /** The key stops working at once. */
  async cancel({ userId }: Actor, id: string): Promise<void> {
    const { keys, changes, activity } = this.#deps
    const cancelled = await keys.delete(userId, id)
    if (cancelled === null) throw new NotFoundError(MISSING)
    changes.publish(userId, { type: 'api-keys.changed' })
    await activity.record(userId, {
      action: ActivityAction.ApiKeyCancelled,
      ...factsOf(cancelled),
    })
  }

  async holderOf(token: string): Promise<KeyHolder | null> {
    if (!isToken(token)) return null
    const { keys, users } = this.#deps
    const key = await keys.findByHash(hashOfToken(token))
    if (key === null) return null
    const owner = await users.findById(key.ownerId)
    if (owner === null) return null
    await this.#noteUse(key)
    return {
      actor: { userId: owner.id, name: owner.name },
      keyId: key.id,
      name: key.name,
      access: key.access,
    }
  }

  /** A request is not refused because this could not be written. */
  async #noteUse({ id, lastUsedAt }: ApiKeyRecord): Promise<void> {
    const { keys, clock, logger } = this.#deps
    const now = clock.now()
    const isNoted =
      lastUsedAt !== null &&
      now.getTime() - Date.parse(lastUsedAt) < USE_NOTED_EVERY_MS
    if (isNoted) return
    try {
      await keys.markUsed(id, now.toISOString())
    } catch (error) {
      logger.warn('When an API key was last used could not be saved', {
        keyId: id,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
}
