// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'

import { MemoryApiKeyDao } from '../dao/memory/api-key-dao.ts'
import { MemoryUserDao } from '../dao/memory/user-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { MemoryLogger } from '../http/logger.ts'
import {
  FixedClock,
  RecordingActivity,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { ApiKeyService, MOST_KEYS } from './api-key-service.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const MINUTE = 60_000

let keys: MemoryApiKeyDao
let clock: FixedClock
let changes: RecordingPublisher
let activity: RecordingActivity
let logger: MemoryLogger
let service: ApiKeyService

beforeEach(() => {
  keys = new MemoryApiKeyDao()
  clock = new FixedClock()
  changes = new RecordingPublisher()
  activity = new RecordingActivity()
  logger = new MemoryLogger()
  const users = new MemoryUserDao()
  for (const { userId, name } of [ANN, BOB]) {
    users.add({
      id: userId,
      name,
      email: `${userId}@example.com`,
      createdAt: '2026-01-01T00:00:00.000Z',
    })
  }
  service = new ApiKeyService({
    keys,
    users,
    clock,
    ids: new SequenceIds('key'),
    changes,
    activity,
    logger,
  })
})

const make = (
  actor = ANN,
  access: KeyAccess = KeyAccess.Read,
  name = 'Script',
) => service.create(actor, { name, access })

describe('making a key', () => {
  it('gives the key once, and keeps only its hash', async () => {
    const made = await make()
    expect(made).toEqual({
      id: 'key-1',
      name: 'Script',
      access: 'read',
      start: made.token.slice(0, 13),
      createdAt: '2026-01-01T00:00:00.000Z',
      lastUsedAt: null,
      token: expect.stringMatching(/^lemonify_[\w-]{43}$/),
    })
    const { token, ...listed } = made
    expect(await service.list(ANN)).toEqual([listed])
    expect(JSON.stringify(await keys.listByOwner('ann'))).not.toContain(token)
  })

  it('makes a different one each time', async () => {
    expect((await make()).token).not.toBe((await make()).token)
  })

  it('tells the person’s open tabs, with nothing of the key', async () => {
    await make()
    expect(changes.eventsFor('ann')).toEqual([{ type: 'api-keys.changed' }])
  })

  it('takes the spaces off the name', async () => {
    expect(await make(ANN, KeyAccess.Read, '  Script ')).toMatchObject({
      name: 'Script',
    })
  })

  it.each([
    [{ name: ' ', access: 'read' }, 'name'],
    [{ name: 'x'.repeat(101), access: 'read' }, 'name'],
    [{ name: 'Script' }, 'access'],
    [{ name: 'Script', access: 'admin' }, 'access'],
    ['nope', undefined],
  ])('refuses %j', async (input, field) => {
    await expect(service.create(ANN, input)).rejects.toMatchObject({
      code: 'invalid_input',
      field,
    })
    expect(await service.list(ANN)).toEqual([])
    expect(changes.eventsFor('ann')).toEqual([])
  })

  it('stops at the most one person may have', async () => {
    for (let count = 0; count < MOST_KEYS; count += 1) await make()
    await expect(make()).rejects.toMatchObject({ code: 'limit_reached' })
    expect(await service.list(ANN)).toHaveLength(MOST_KEYS)
    expect((await make(BOB)).name).toBe('Script')
  })
})

describe('what is remembered of a key', () => {
  it('is that it was made and cancelled, with its name and access and nothing of the key', async () => {
    const { token } = await make(ANN, KeyAccess.Full, 'Backup')
    await service.cancel(ANN, 'key-1')
    const key = { id: 'key-1', name: 'Backup', access: 'full' }
    expect(activity.recorded).toEqual([
      { userId: 'ann', event: { action: 'api-key-made', ...key } },
      { userId: 'ann', event: { action: 'api-key-cancelled', ...key } },
    ])
    expect(JSON.stringify(activity.recorded)).not.toContain(token.slice(9))
  })

  it('is nothing when another person tried to cancel it', async () => {
    await make()
    await expect(service.cancel(BOB, 'key-1')).rejects.toThrow()
    expect(activity.recorded).toHaveLength(1)
  })
})

describe('who holds a key', () => {
  it('is the person who made it, with what the key may do', async () => {
    const { token } = await make(ANN, KeyAccess.Full)
    expect(await service.holderOf(token)).toEqual({
      actor: ANN,
      keyId: 'key-1',
      name: 'Script',
      access: 'full',
    })
  })

  it('is nobody for a key that was never made, is not one, or is of an account that is gone', async () => {
    const { token } = await make()
    const other = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A')
    for (const wrong of [other, token.toUpperCase(), 'nope', '']) {
      expect(await service.holderOf(wrong)).toBeNull()
    }
    const gone = await make({ userId: 'gone', name: 'Gone' })
    expect(await service.holderOf(gone.token)).toBeNull()
  })

  it('is written down as used, at most once a minute', async () => {
    const { token } = await make()
    const lastUsed = async () => (await service.list(ANN))[0]?.lastUsedAt
    clock.advance(MINUTE)
    await service.holderOf(token)
    expect(await lastUsed()).toBe('2026-01-01T00:01:00.000Z')
    clock.advance(MINUTE / 2)
    await service.holderOf(token)
    expect(await lastUsed()).toBe('2026-01-01T00:01:00.000Z')
    clock.advance(MINUTE / 2)
    await service.holderOf(token)
    expect(await lastUsed()).toBe('2026-01-01T00:02:00.000Z')
  })

  it('is still known when that cannot be written down, and the log never has the key', async () => {
    const { token } = await make()
    keys.markUsed = async () => {
      throw new Error('disk full')
    }
    expect(await service.holderOf(token)).toMatchObject({ actor: ANN })
    expect(logger.lines).toEqual([
      expect.objectContaining({
        level: 'warn',
        fields: { keyId: 'key-1', detail: 'disk full' },
      }),
    ])
    expect(JSON.stringify(logger.lines)).not.toContain(token)
  })
})

describe('cancelling a key', () => {
  it('stops it working at once, and tells the open tabs', async () => {
    const { id, token } = await make()
    changes.clear()
    await service.cancel(ANN, id)
    expect(await service.holderOf(token)).toBeNull()
    expect(await service.list(ANN)).toEqual([])
    expect(changes.eventsFor('ann')).toEqual([{ type: 'api-keys.changed' }])
  })

  it('is refused for a key that is someone else’s or was never made', async () => {
    const { id, token } = await make()
    await expect(service.cancel(BOB, id)).rejects.toMatchObject({
      code: 'not_found',
    })
    await expect(service.cancel(ANN, 'key-9')).rejects.toMatchObject({
      code: 'not_found',
    })
    expect(await service.holderOf(token)).not.toBeNull()
  })
})
