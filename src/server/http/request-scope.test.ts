// @vitest-environment node
import { afterEach, describe, expect, it, vi } from 'vitest'

import { consoleLogger } from './logger.ts'
import {
  currentRequestId,
  currentTab,
  inRequest,
  withRequestId,
  withTab,
} from './request-scope.ts'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('the request scope', () => {
  it('has no id outside a request', () => {
    expect(currentRequestId()).toBeUndefined()
  })

  it('gives each request an id of its own, kept across awaits', async () => {
    const seen = await Promise.all(
      [1, 2].map(() =>
        inRequest(async (id) => {
          await new Promise((resolve) => setTimeout(resolve, 1))
          expect(currentRequestId()).toBe(id)
          return id
        }),
      ),
    )
    expect(new Set(seen).size).toBe(2)
  })

  it('keeps the id of the request it is already in', () => {
    withRequestId('first', () => {
      inRequest((id) => expect(id).toBe('first'))
    })
  })

  it('keeps the tab that asked beside the id, and not for the Jobs it queued', () => {
    inRequest((id) => {
      expect(currentTab()).toBeUndefined()
      withTab('tab-1', () => {
        expect(currentRequestId()).toBe(id)
        expect(currentTab()).toBe('tab-1')
        withRequestId(id, () => expect(currentTab()).toBeUndefined())
      })
    })
  })

  it('puts the id on every log line, and leaves it out where there is none', () => {
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined)
    withRequestId('abc', () => consoleLogger.info('inside'))
    consoleLogger.info('outside')
    const [inside, outside] = log.mock.calls.map(([line]) =>
      JSON.parse(String(line)),
    )
    expect(inside).toMatchObject({ message: 'inside', requestId: 'abc' })
    expect(outside).not.toHaveProperty('requestId')
  })
})
