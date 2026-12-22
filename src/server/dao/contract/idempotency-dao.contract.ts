import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { IdempotencyState } from '../idempotency-dao.ts'
import type { IdempotencyDao, IdempotencyRecord } from '../idempotency-dao.ts'

export type IdempotencyDaoFixture = {
  dao: IdempotencyDao
  seedUser(id: string): Promise<void>
  close(): Promise<void>
}

const YESTERDAY = '2026-01-01T12:00:00.000Z'
const NOW = '2026-01-02T12:00:00.000Z'

function record(overrides: Partial<IdempotencyRecord> = {}): IdempotencyRecord {
  return {
    ownerId: 'ann',
    key: 'k1',
    fingerprint: 'make-a',
    state: IdempotencyState.Working,
    answer: null,
    createdAt: NOW,
    ...overrides,
  }
}

/** Every IdempotencyDao implementation must pass these. */
export function idempotencyDaoContract(
  implementation: string,
  create: () => Promise<IdempotencyDaoFixture>,
): void {
  describe(`IdempotencyDao contract: ${implementation}`, () => {
    let fixture: IdempotencyDaoFixture
    let dao: IdempotencyDao

    beforeEach(async () => {
      fixture = await create()
      dao = fixture.dao
      await fixture.seedUser('ann')
      await fixture.seedUser('bob')
    })

    afterEach(async () => {
      await fixture.close()
    })

    it('claims a new key once, then gives back who holds it', async () => {
      expect(await dao.claim(record(), YESTERDAY)).toBeNull()
      expect(
        await dao.claim(record({ fingerprint: 'make-b' }), YESTERDAY),
      ).toEqual(record())
    })

    it('lets only one of several claims at once through', async () => {
      const claims = await Promise.all(
        ['a', 'b', 'c', 'd'].map((fingerprint) =>
          dao.claim(record({ fingerprint }), YESTERDAY),
        ),
      )
      expect(claims.filter((held) => held === null)).toHaveLength(1)
    })

    it('keeps each User’s keys apart', async () => {
      await dao.claim(record(), YESTERDAY)
      expect(await dao.claim(record({ ownerId: 'bob' }), YESTERDAY)).toBeNull()
    })

    it('keeps the answer', async () => {
      await dao.claim(record(), YESTERDAY)
      await dao.settle('ann', 'k1', {
        state: IdempotencyState.Answered,
        answer: '{"id": "a"}',
      })
      const held = await dao.claim(record(), YESTERDAY)
      expect(held?.state).toBe(IdempotencyState.Answered)
      expect(JSON.parse(held?.answer ?? '')).toEqual({ id: 'a' })
    })

    it('forgets a deleted key', async () => {
      await dao.claim(record(), YESTERDAY)
      await dao.delete('ann', 'k1')
      expect(await dao.claim(record(), YESTERDAY)).toBeNull()
    })

    it('replaces a key that has expired, its answer included', async () => {
      await dao.claim(
        record({
          createdAt: '2025-12-01T00:00:00.000Z',
          state: IdempotencyState.Answered,
          answer: '{"id": "old"}',
        }),
        YESTERDAY,
      )
      expect(await dao.claim(record(), YESTERDAY)).toBeNull()
      expect(await dao.claim(record(), YESTERDAY)).toEqual(record())
    })

    it('deletes the keys first used before a time, and says how many', async () => {
      await dao.claim(
        record({ key: 'old', createdAt: '2025-12-01T00:00:00.000Z' }),
        '2025-01-01T00:00:00.000Z',
      )
      await dao.claim(record(), YESTERDAY)
      expect(await dao.deleteBefore(YESTERDAY)).toBe(1)
      expect(await dao.claim(record(), YESTERDAY)).toEqual(record())
    })
  })
}
