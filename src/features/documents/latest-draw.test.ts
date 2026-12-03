import { describe, expect, it } from 'vitest'

import { LatestDraw } from '@/features/documents/latest-draw'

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

  it('waits for the draw running, and never starts one dropped while it waited, so only the latest is drawn', async () => {
    const draws = new LatestDraw()
    const started: string[] = []
    const running = deferred()
    const first = draws.run('doc', new AbortController().signal, () => {
      started.push('first')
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
    expect(started).toEqual(['first'])
    running.resolve('first')
    expect(await first).toBe('first')
    expect(await second).toBeUndefined()
    expect(await third).toBe('third')
    expect(started).toEqual(['first', 'third'])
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
