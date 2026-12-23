// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { MemoryIdempotencyDao } from '../dao/memory/idempotency-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { NotFoundError } from '../errors.ts'
import { FixedClock } from '../testing/fakes.ts'
import { IdempotencyService } from './idempotency-service.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const REQUEST = { key: 'k1', fingerprint: 'make a document' }
const HOUR = 3_600_000

let clock: FixedClock
let service: IdempotencyService
let made: number
let make: () => Promise<{ id: number }>

beforeEach(() => {
  clock = new FixedClock()
  service = new IdempotencyService({ keys: new MemoryIdempotencyDao(), clock })
  made = 0
  make = async () => {
    made += 1
    return { id: made }
  }
})

describe('IdempotencyService', () => {
  it('does the same request once and gives the first answer again', async () => {
    expect(await service.once(ANN, REQUEST, make)).toEqual({ id: 1 })
    expect(await service.once(ANN, REQUEST, make)).toEqual({ id: 1 })
    expect(made).toBe(1)
  })

  it('gives no answer again too', async () => {
    const nothing = vi.fn(async () => undefined)
    expect(await service.once(ANN, REQUEST, nothing)).toBeUndefined()
    expect(await service.once(ANN, REQUEST, nothing)).toBeUndefined()
    expect(nothing).toHaveBeenCalledTimes(1)
  })

  it('does not keep an answer that holds a secret, and says so when it is asked for again', async () => {
    const keys = new MemoryIdempotencyDao()
    service = new IdempotencyService({ keys, clock })
    const settle = vi.spyOn(keys, 'settle')
    const options = { keepsAnswer: false }
    expect(await service.once(ANN, REQUEST, make, options)).toEqual({ id: 1 })
    expect(settle).toHaveBeenCalledWith('ann', 'k1', {
      state: 'answered',
      answer: null,
    })
    await expect(
      service.once(ANN, REQUEST, make, options),
    ).rejects.toMatchObject({ code: 'answer_not_kept' })
    expect(made).toBe(1)
  })

  it('does it again for another key or another person', async () => {
    await service.once(ANN, REQUEST, make)
    await service.once(ANN, { ...REQUEST, key: 'k2' }, make)
    await service.once(BOB, REQUEST, make)
    expect(made).toBe(3)
  })

  it('refuses a key that was used for a different request', async () => {
    await service.once(ANN, REQUEST, make)
    await expect(
      service.once(ANN, { ...REQUEST, fingerprint: 'other' }, make),
    ).rejects.toMatchObject({ code: 'idempotency_key_reused' })
    expect(made).toBe(1)
  })

  it('refuses the same request while the first is still being worked on', async () => {
    let finish = (): void => undefined
    const slow = service.once(ANN, REQUEST, async () => {
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      return make()
    })
    await expect(service.once(ANN, REQUEST, make)).rejects.toMatchObject({
      code: 'request_in_progress',
    })
    finish()
    await slow
    expect(await service.once(ANN, REQUEST, make)).toEqual({ id: 1 })
  })

  it('lets a refused request be sent again, since nothing was done', async () => {
    await expect(
      service.once(ANN, REQUEST, async () => {
        throw new NotFoundError('missing')
      }),
    ).rejects.toThrow('missing')
    expect(await service.once(ANN, REQUEST, make)).toEqual({ id: 1 })
  })

  it('does not do a request again after an unexpected failure, which may have done part of it', async () => {
    await expect(
      service.once(ANN, REQUEST, async () => {
        throw new Error('the connection was lost')
      }),
    ).rejects.toThrow('the connection was lost')
    await expect(service.once(ANN, REQUEST, make)).rejects.toMatchObject({
      code: 'outcome_unknown',
    })
    expect(made).toBe(0)
  })

  it('says the outcome is unknown when the process of the first one is gone', async () => {
    void service.once(ANN, REQUEST, () => new Promise(() => undefined))
    clock.advance(2 * HOUR)
    await expect(service.once(ANN, REQUEST, make)).rejects.toMatchObject({
      code: 'outcome_unknown',
    })
  })

  it('forgets a key after a day', async () => {
    await service.once(ANN, REQUEST, make)
    clock.advance(25 * HOUR)
    expect(await service.once(ANN, REQUEST, make)).toEqual({ id: 2 })
    clock.advance(25 * HOUR)
    expect(await service.sweep()).toBe(1)
  })

  it.each(['', 'x'.repeat(256), 'two words', 'é'])(
    'refuses the key %j',
    async (key) => {
      await expect(
        service.once(ANN, { ...REQUEST, key }, make),
      ).rejects.toMatchObject({ code: 'invalid_idempotency_key' })
      expect(made).toBe(0)
    },
  )
})
