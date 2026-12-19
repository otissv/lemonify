import { beforeEach, describe, expect, it, vi } from 'vitest'

import { cancelToolRun, startToolRun } from '@/features/ai/tool-run'
import type { ToolRunRequest } from '@/features/ai/tool-run'
import { resetStores } from '@/store/reset-stores'
import { useToolRunStore } from '@/store/tool-run-store'

const REQUEST: ToolRunRequest = {
  key: 'removal:doc',
  documentId: 'doc',
  name: 'Object removal',
  label: 'Removing the object',
  problemOf: () => 'Object removal failed.',
}

const runs = () => useToolRunStore.getState().runs
const problems = () => useToolRunStore.getState().problems

beforeEach(() => {
  resetStores()
})

describe('an AI tool run', () => {
  it('keeps how far it has got until it ends', async () => {
    const seen: unknown[] = []
    const done = await startToolRun(REQUEST, async (_signal, report) => {
      report('Preparing', 0.5)
      seen.push(runs()[REQUEST.key])
      return true
    })
    expect(done).toBe(true)
    expect(seen).toMatchObject([{ label: 'Preparing', fraction: 0.5 }])
    expect(runs()).toEqual({})
    expect(problems()).toEqual({})
  })

  it('keeps why it failed', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => {})
    const done = await startToolRun(REQUEST, async () => {
      throw new Error('GPU lost')
    })
    expect(done).toBe(false)
    expect(problems()[REQUEST.key]).toBe('Object removal failed.')
    expect(runs()).toEqual({})
  })

  it('stops when cancelled, with nothing to report', async () => {
    const running = startToolRun(
      REQUEST,
      (signal) =>
        new Promise<boolean>((_resolve, reject) => {
          signal.addEventListener('abort', () => reject(new Error('stopped')))
        }),
    )
    cancelToolRun(REQUEST.key)
    expect(await running).toBe(false)
    expect(runs()).toEqual({})
    expect(problems()).toEqual({})
  })
})
