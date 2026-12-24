// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { HealthState } from '../health/readiness.ts'
import {
  SYSTEM_HEADERS,
  isSystemPath,
  readinessResponse,
  upResponse,
} from './system-routes.ts'

describe('the addresses that programs watch', () => {
  it('are the health checks and the metrics, and no page', () => {
    for (const path of ['/health', '/health/ready', '/metrics']) {
      expect(isSystemPath(path)).toBe(true)
    }
    for (const path of ['/', '/healthy', '/library', '/api/v1/jobs']) {
      expect(isSystemPath(path)).toBe(false)
    }
  })

  it('are never kept by a cache, and hold nothing a browser may run', () => {
    expect(SYSTEM_HEADERS).toMatchObject({
      'Cache-Control': 'no-store',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'X-Content-Type-Options': 'nosniff',
    })
  })
})

describe('the health checks', () => {
  it('say the server is up', async () => {
    const response = upResponse()
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual({ status: 'ok' })
  })

  it('answer 200 when everything can be used', async () => {
    const health = {
      status: HealthState.Ok,
      checks: { database: HealthState.Ok },
    }
    const response = readinessResponse(health)
    expect(response.status).toBe(200)
    expect(await response.json()).toEqual(health)
  })

  it('answer 503 when something cannot be used, so a load balancer sends nobody here', () => {
    const response = readinessResponse({
      status: HealthState.Unavailable,
      checks: { database: HealthState.Unavailable },
    })
    expect(response.status).toBe(503)
  })
})
