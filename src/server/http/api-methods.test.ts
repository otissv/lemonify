import { describe, expect, it } from 'vitest'

import { ROUTE_METHODS, notFoundRoute } from './api-methods.ts'

const context = { request: new Request('http://localhost/api/x'), params: {} }

describe('notFoundRoute', () => {
  it('answers every method 404 in the project’s error shape', async () => {
    const handlers = notFoundRoute()

    for (const method of ROUTE_METHODS) {
      const response = await handlers[method](context)
      expect(response.status).toBe(404)
      expect(await response.json()).toEqual({
        data: [],
        error: 'There is nothing at this address.',
      })
    }
  })
})
