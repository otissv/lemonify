import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { KeyAccess } from '@/features/api-keys/api-key'

import type { ApiKeyDao, ApiKeyRecord } from '../api-key-dao.ts'

export type ApiKeyDaoFixture = {
  dao: ApiKeyDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const MOST = 3

function record(
  id: string,
  overrides: Partial<ApiKeyRecord> = {},
): ApiKeyRecord {
  return {
    id,
    ownerId: 'ann',
    name: `Key ${id}`,
    access: KeyAccess.Read,
    tokenHash: `hash-${id}`,
    start: 'lemonify_abcd',
    createdAt: '2026-01-01T00:00:00.000Z',
    lastUsedAt: null,
    ...overrides,
  }
}

/** Every ApiKeyDao implementation must pass these. */
export function apiKeyDaoContract(
  implementation: string,
  create: () => Promise<ApiKeyDaoFixture>,
): void {
  describe(`ApiKeyDao contract: ${implementation}`, () => {
    let fixture: ApiKeyDaoFixture
    let dao: ApiKeyDao

    beforeEach(async () => {
      fixture = await create()
      dao = fixture.dao
      await fixture.seedUser('ann')
      await fixture.seedUser('bob')
    })

    afterEach(async () => {
      await fixture.close()
    })

    it('stores a key and finds it by its hash', async () => {
      const key = record('1', { access: KeyAccess.Full })
      expect(await dao.insert(key, MOST)).toBe(true)
      expect(await dao.findByHash('hash-1')).toEqual(key)
      expect(await dao.findByHash('hash-2')).toBeNull()
    })

    it('lists only the owner’s keys, newest first', async () => {
      const older = record('1')
      const newer = record('2', { createdAt: '2026-01-02T00:00:00.000Z' })
      await dao.insert(older, MOST)
      await dao.insert(newer, MOST)
      await dao.insert(record('3', { ownerId: 'bob' }), MOST)
      expect(await dao.listByOwner('ann')).toEqual([newer, older])
    })

    it('stores no more than the most one person may have, however many are made at once', async () => {
      const stored = await Promise.all(
        ['1', '2', '3', '4', '5'].map((id) => dao.insert(record(id), MOST)),
      )
      expect(stored.filter(Boolean)).toHaveLength(MOST)
      expect(await dao.listByOwner('ann')).toHaveLength(MOST)
      expect(await dao.insert(record('6', { ownerId: 'bob' }), MOST)).toBe(true)
    })

    it('keeps when a key was last used', async () => {
      await dao.insert(record('1'), MOST)
      await dao.insert(record('2'), MOST)
      await dao.markUsed('1', '2026-02-01T00:00:00.000Z')
      expect(await dao.findByHash('hash-1')).toMatchObject({
        lastUsedAt: '2026-02-01T00:00:00.000Z',
      })
      expect(await dao.findByHash('hash-2')).toMatchObject({ lastUsedAt: null })
    })

    it('deletes a key for its owner only', async () => {
      const key = record('1')
      await dao.insert(key, MOST)
      expect(await dao.delete('bob', '1')).toBeNull()
      expect(await dao.findByHash('hash-1')).not.toBeNull()
      expect(await dao.delete('ann', '1')).toEqual(key)
      expect(await dao.findByHash('hash-1')).toBeNull()
      expect(await dao.delete('ann', '1')).toBeNull()
    })
  })
}
