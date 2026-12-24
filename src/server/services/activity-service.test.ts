// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { ActivityAction, Through } from '@/features/activity/activity'

import { MemoryActivityDao } from '../dao/memory/activity-dao.ts'
import { MemoryLogger } from '../http/logger.ts'
import { inRequest, withCaller } from '../http/request-scope.ts'
import {
  FixedClock,
  RecordingPublisher,
  SequenceIds,
} from '../testing/fakes.ts'
import { ActivityService } from './activity-service.ts'

const ANN = { userId: 'ann', name: 'Ann' }
const DAY_MS = 86_400_000
const SIGNED_IN = { action: ActivityAction.SignedIn } as const

let dao: MemoryActivityDao
let clock: FixedClock
let changes: RecordingPublisher
let logger: MemoryLogger
let service: ActivityService

beforeEach(() => {
  dao = new MemoryActivityDao()
  clock = new FixedClock()
  changes = new RecordingPublisher()
  logger = new MemoryLogger()
  service = new ActivityService({
    clock,
    changes,
    logger,
    activity: dao,
    ids: new SequenceIds(),
  })
})

describe('what was done with an account', () => {
  it('is kept with when, through what and in which request', async () => {
    const helper = { id: 'agent-1', name: 'Helper' }
    const requestId = await inRequest(async (id) => {
      await withCaller({ through: Through.Agent, by: helper }, () =>
        service.record('ann', SIGNED_IN),
      )
      return id
    })
    expect((await service.list(ANN)).items).toEqual([
      {
        id: 'id-1',
        at: '2026-01-01T00:00:00.000Z',
        event: SIGNED_IN,
        through: Through.Agent,
        by: helper,
        requestId,
      },
    ])
  })

  it('was done on the website in a request that no key or agent sent', async () => {
    await inRequest(() => service.record('ann', SIGNED_IN))
    expect((await service.list(ANN)).items[0]).toMatchObject({
      through: Through.Website,
      by: null,
    })
  })

  it('was done on the command line outside any request', async () => {
    await service.record('ann', SIGNED_IN)
    expect((await service.list(ANN)).items[0]).toMatchObject({
      through: Through.CommandLine,
      by: null,
      requestId: null,
    })
  })

  it('is told to the person’s open tabs', async () => {
    await service.record('ann', SIGNED_IN)
    expect(changes.eventsFor('ann')).toEqual([{ type: 'activity.changed' }])
  })

  it('goes to the log when it cannot be kept, and never stops what was done', async () => {
    vi.spyOn(dao, 'insert').mockRejectedValue(new Error('disk full'))
    await service.record('ann', SIGNED_IN)
    expect(logger.lines).toEqual([
      {
        level: 'error',
        message: 'What was done with an account could not be kept',
        fields: {
          userId: 'ann',
          event: '{"action":"signed-in"}',
          through: Through.CommandLine,
          by: null,
          detail: 'disk full',
        },
      },
    ])
    expect(changes.sent).toEqual([])
  })

  it('is each person’s own, a page at a time', async () => {
    for (const _ of [1, 2, 3]) {
      await service.record('ann', SIGNED_IN)
      clock.advance(1000)
    }
    await service.record('bob', SIGNED_IN)
    const first = await service.list(ANN, { limit: 2 })
    expect(first.items.map(({ id }) => id)).toEqual(['id-3', 'id-2'])
    const second = await service.list(ANN, { limit: 2, after: first.next })
    expect(second.items.map(({ id }) => id)).toEqual(['id-1'])
    expect(second.next).toBeNull()
    await expect(service.list(ANN, { sort: 'size' })).rejects.toThrow(
      'That is not a way to list activity.',
    )
  })

  it('is forgotten when it is older than the settings say', async () => {
    await service.record('ann', SIGNED_IN)
    clock.advance(3 * DAY_MS)
    await service.record('ann', SIGNED_IN)
    expect(await service.sweep(2)).toBe(1)
    expect((await service.list(ANN)).items).toHaveLength(1)
  })
})
