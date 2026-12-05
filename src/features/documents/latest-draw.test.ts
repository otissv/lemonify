import { describe, expect, it, vi } from 'vitest'

import { LATE_ANSWER_MS, LatestDraw } from '@/features/documents/latest-draw'

function deferred(): {
  promise: Promise<string>
  resolve: (value: string) => void
} {
  let resolve: (value: string) => void = () => {}
  const promise = new Promise<string>((settle) => {
    resolve = settle
  })
  return { promise, resolve }
}

describe('the latest draw of a picture', () => {
  it('starts a draw at once when none is running', async () => {
    const draws = new LatestDraw()
    const started: string[] = []
    const drawn = draws.run('doc', new AbortController().signal, async () => {
      started.push('first')
      return 'first'
    })
    expect(await drawn).toBe('first')
    expect(started).toEqual(['first'])
  })

  it('waits for the draw running to send its request, and never starts one dropped while it waited, so only the latest is drawn', async () => {
    const draws = new LatestDraw()
    const started: string[] = []
    const running = deferred()
    let send = (): void => {}
    const first = draws.run('doc', new AbortController().signal, (sent) => {
      started.push('first')
      send = sent
      return running.promise
    })
    const dropped = new AbortController()
    const second = draws.run('doc', dropped.signal, async () => {
      started.push('second')
      return 'second'
    })
    const third = draws.run('doc', new AbortController().signal, async () => {
      started.push('third')
      return 'third'
    })
    dropped.abort()
    await Promise.resolve()
    expect(started).toEqual(['first'])
    send()
    expect(await second).toBeUndefined()
    expect(await third).toBe('third')
    expect(started).toEqual(['first', 'third'])
    running.resolve('first')
    expect(await first).toBe('first')
  })

  it('starts the next draw when the one before sent its request and its answer is late, so a page slow to take answers does not hold the next frame back', async () => {
    vi.useFakeTimers()
    try {
      const draws = new LatestDraw()
      const started: string[] = []
      const answer = deferred()
      const first = draws.run('doc', new AbortController().signal, (sent) => {
        started.push('first')
        sent()
        return answer.promise
      })
      const second = draws.run(
        'doc',
        new AbortController().signal,
        async () => {
          started.push('second')
          return 'second'
        },
      )
      await vi.advanceTimersByTimeAsync(LATE_ANSWER_MS - 1)
      expect(started).toEqual(['first'])
      await vi.advanceTimersByTimeAsync(1)
      expect(started).toEqual(['first', 'second'])
      expect(await second).toBe('second')
      answer.resolve('first')
      expect(await first).toBe('first')
    } finally {
      vi.useRealTimers()
    }
  })

  it('starts the next draw as soon as the one before is answered in time, so two requests never reach the engine together when its answers come promptly', async () => {
    const draws = new LatestDraw()
    const started: string[] = []
    const answer = deferred()
    const first = draws.run('doc', new AbortController().signal, (sent) => {
      started.push('first')
      sent()
      return answer.promise
    })
    const second = draws.run('doc', new AbortController().signal, async () => {
      started.push('second')
      return 'second'
    })
    await Promise.resolve()
    expect(started).toEqual(['first'])
    answer.resolve('first')
    expect(await first).toBe('first')
    expect(await second).toBe('second')
    expect(started).toEqual(['first', 'second'])
  })

  it('has at most two draws of a picture waiting for answers, the third waiting for the first to be answered', async () => {
    const draws = new LatestDraw()
    const started: string[] = []
    const first = deferred()
    const second = deferred()
    const firstDrawn = draws.run(
      'doc',
      new AbortController().signal,
      (sent) => {
        started.push('first')
        sent()
        return first.promise
      },
    )
    const secondDrawn = draws.run(
      'doc',
      new AbortController().signal,
      (sent) => {
        started.push('second')
        sent()
        return second.promise
      },
    )
    const third = draws.run('doc', new AbortController().signal, async () => {
      started.push('third')
      return 'third'
    })
    await new Promise((resolve) => setTimeout(resolve, LATE_ANSWER_MS * 3))
    expect(started).toEqual(['first', 'second'])
    first.resolve('first')
    expect(await firstDrawn).toBe('first')
    expect(await third).toBe('third')
    second.resolve('second')
    expect(await secondDrawn).toBe('second')
  })

  it('starts the next draw when the one before ends without sending anything', async () => {
    const draws = new LatestDraw()
    const first = draws.run(
      'doc',
      new AbortController().signal,
      async () => undefined,
    )
    const next = draws.run(
      'doc',
      new AbortController().signal,
      async () => 'next',
    )
    expect(await first).toBeUndefined()
    expect(await next).toBe('next')
  })

  it('goes on after a draw fails', async () => {
    const draws = new LatestDraw()
    const failed = draws.run('doc', new AbortController().signal, async () => {
      throw new Error('broken')
    })
    const next = draws.run(
      'doc',
      new AbortController().signal,
      async () => 'next',
    )
    await expect(failed).rejects.toThrow('broken')
    expect(await next).toBe('next')
  })

  it('draws different pictures side by side', async () => {
    const draws = new LatestDraw()
    const running = deferred()
    const started: string[] = []
    void draws.run('doc', new AbortController().signal, () => {
      started.push('doc')
      return running.promise
    })
    const other = draws.run(
      'workflow',
      new AbortController().signal,
      async () => {
        started.push('workflow')
        return 'workflow'
      },
    )
    expect(await other).toBe('workflow')
    expect(started).toEqual(['doc', 'workflow'])
    running.resolve('doc')
  })
})
