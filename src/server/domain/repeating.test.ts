// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MemoryLogger } from '../http/logger.ts'
import { repeat } from './repeating.ts'

const EVERY_MS = 1000

let logger: MemoryLogger

beforeEach(() => {
  vi.useFakeTimers()
  logger = new MemoryLogger()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('work that repeats', () => {
  it('is done again after each wait, until it is stopped', async () => {
    const work = vi.fn(async () => {})
    const repeating = repeat({ name: 'A', everyMs: EVERY_MS, logger, work })
    expect(work).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(EVERY_MS * 2)
    expect(work).toHaveBeenCalledTimes(2)
    await repeating.stop()
    await vi.advanceTimersByTimeAsync(EVERY_MS * 5)
    expect(work).toHaveBeenCalledTimes(2)
  })

  it('is never done twice at once, however long it takes', async () => {
    let finish = (): void => undefined
    const work = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const repeating = repeat({ name: 'A', everyMs: EVERY_MS, logger, work })
    await vi.advanceTimersByTimeAsync(EVERY_MS * 10)
    expect(work).toHaveBeenCalledTimes(1)
    finish()
    await vi.advanceTimersByTimeAsync(EVERY_MS)
    expect(work).toHaveBeenCalledTimes(2)
    finish()
    await repeating.stop()
  })

  it('goes on after a failure, which it logs by name', async () => {
    const work = vi.fn(async () => {
      throw new Error('The database is not up.')
    })
    const repeating = repeat({
      name: 'Checking alerts',
      everyMs: EVERY_MS,
      logger,
      work,
    })
    await vi.advanceTimersByTimeAsync(EVERY_MS * 2)
    expect(work).toHaveBeenCalledTimes(2)
    expect(logger.lines[0]).toEqual({
      level: 'error',
      message: 'Checking alerts failed',
      fields: { detail: 'The database is not up.' },
    })
    await repeating.stop()
  })

  it('is waited for when it is stopped in the middle', async () => {
    let isDone = false
    const work = async (): Promise<void> => {
      await new Promise((resolve) => setTimeout(resolve, 500))
      isDone = true
    }
    const repeating = repeat({ name: 'A', everyMs: EVERY_MS, logger, work })
    await vi.advanceTimersByTimeAsync(EVERY_MS)
    const stopping = repeating.stop()
    await vi.advanceTimersByTimeAsync(500)
    await stopping
    expect(isDone).toBe(true)
  })

  it('can be asked for at once, and once more when it was asked for in the middle', async () => {
    let finish = (): void => undefined
    const work = vi.fn(
      () =>
        new Promise<void>((resolve) => {
          finish = resolve
        }),
    )
    const repeating = repeat({ name: 'A', everyMs: EVERY_MS, logger, work })
    repeating.now()
    await vi.advanceTimersByTimeAsync(0)
    expect(work).toHaveBeenCalledTimes(1)
    repeating.now()
    repeating.now()
    finish()
    await vi.advanceTimersByTimeAsync(0)
    expect(work).toHaveBeenCalledTimes(2)
    finish()
    await repeating.stop()
    repeating.now()
    await vi.advanceTimersByTimeAsync(EVERY_MS)
    expect(work).toHaveBeenCalledTimes(2)
  })
})
