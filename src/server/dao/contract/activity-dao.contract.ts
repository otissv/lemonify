import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { ActivityAction, Through } from '@/features/activity/activity'

import type { ActivityDao, ActivityRecord } from '../activity-dao.ts'

export type ActivityDaoFixture = {
  dao: ActivityDao
  close(): Promise<void>
}

function record(
  id: string,
  day: number,
  overrides: Partial<ActivityRecord> = {},
): ActivityRecord {
  return {
    id,
    ownerId: 'ann',
    at: `2026-01-0${day}T00:00:00.000Z`,
    event: { action: ActivityAction.SignedIn },
    through: Through.Website,
    by: null,
    requestId: 'request-1',
    ...overrides,
  }
}

const NEWEST = { limit: 10, descending: true }

/** Every ActivityDao implementation must pass these. */
export function activityDaoContract(
  implementation: string,
  create: () => Promise<ActivityDaoFixture>,
): void {
  describe(`ActivityDao contract: ${implementation}`, () => {
    let fixture: ActivityDaoFixture
    let dao: ActivityDao

    beforeEach(async () => {
      fixture = await create()
      dao = fixture.dao
    })

    afterEach(() => fixture.close())

    it('gives back all that was kept: what, through what, and when', async () => {
      const deleted = record('1', 1, {
        event: {
          action: ActivityAction.Deleted,
          kind: 'image',
          count: 3,
          ids: ['a', 'b', 'c'],
        },
        through: Through.Agent,
        by: { id: 'agent-1', name: 'Helper' },
      })
      const byCommand = record('2', 2, {
        through: Through.CommandLine,
        requestId: null,
      })
      await dao.insert(deleted)
      await dao.insert(byCommand)
      expect(await dao.listPage('ann', NEWEST)).toEqual([byCommand, deleted])
    })

    it('gives a page of one person’s, in either order', async () => {
      for (const day of [1, 2, 3]) await dao.insert(record(`${day}`, day))
      await dao.insert(record('4', 4, { ownerId: 'bob' }))
      const first = await dao.listPage('ann', { limit: 2, descending: true })
      expect(first.map(({ id }) => id)).toEqual(['3', '2'])
      const position = { key: '2026-01-02T00:00:00.000Z', id: '2' }
      const next = await dao.listPage('ann', {
        ...NEWEST,
        from: { position, backwards: false },
      })
      expect(next.map(({ id }) => id)).toEqual(['1'])
      const oldest = await dao.listPage('ann', { limit: 1, descending: false })
      expect(oldest.map(({ id }) => id)).toEqual(['1'])
    })

    it('deletes what is too old', async () => {
      for (const day of [1, 2, 3]) await dao.insert(record(`${day}`, day))
      expect(await dao.deleteBefore('2026-01-03T00:00:00.000Z')).toBe(2)
      expect(await dao.listPage('ann', NEWEST)).toHaveLength(1)
    })
  })
}
