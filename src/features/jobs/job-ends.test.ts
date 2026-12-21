import { afterEach, describe, expect, it } from 'vitest'

import {
  jobEnded,
  jobsMayHaveEnded,
  untilJobMayHaveEnded,
} from '@/features/jobs/job-ends'

async function settled(promise: Promise<void>): Promise<boolean> {
  let done = false
  void promise.then(() => {
    done = true
  })
  await Promise.resolve()
  await Promise.resolve()
  return done
}

describe('waiting to hear that a Job ended', () => {
  const controller = new AbortController()

  afterEach(() => {
    jobsMayHaveEnded()
  })

  it('ends when the live-update channel says that Job ended, and not for another', async () => {
    const waiting = untilJobMayHaveEnded('j1', controller.signal)

    jobEnded('j2')
    expect(await settled(waiting)).toBe(false)

    jobEnded('j1')
    expect(await settled(waiting)).toBe(true)
  })

  it('ends for every Job when the tab catches up, as what it missed is not known', async () => {
    const first = untilJobMayHaveEnded('j1', controller.signal)
    const second = untilJobMayHaveEnded('j2', controller.signal)

    jobsMayHaveEnded()

    expect(await settled(first)).toBe(true)
    expect(await settled(second)).toBe(true)
  })

  it('ends when the wait is given up', async () => {
    const giveUp = new AbortController()
    const waiting = untilJobMayHaveEnded('j1', giveUp.signal)

    giveUp.abort()

    expect(await settled(waiting)).toBe(true)
  })

  it('ends at once when the wait was already given up', async () => {
    const giveUp = new AbortController()
    giveUp.abort()

    expect(await settled(untilJobMayHaveEnded('j1', giveUp.signal))).toBe(true)
  })

  it('is not woken by an announcement that came before it began', async () => {
    jobEnded('j1')

    expect(await settled(untilJobMayHaveEnded('j1', controller.signal))).toBe(
      false,
    )
  })
})
