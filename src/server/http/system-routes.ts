import { HealthState } from '../health/readiness.ts'
import type { Health } from '../health/readiness.ts'

export const HEALTH_PATH = '/health'
export const READY_PATH = '/health/ready'
export const METRICS_PATH = '/metrics'

const SYSTEM_PATHS: ReadonlySet<string> = new Set([
  HEALTH_PATH,
  READY_PATH,
  METRICS_PATH,
])
const UNAVAILABLE_STATUS = 503

/** What these answers carry in place of a page's headers, which come from settings that may not have been read. */
export const SYSTEM_HEADERS: Readonly<Record<string, string>> = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'X-Content-Type-Options': 'nosniff',
  'X-Frame-Options': 'DENY',
}

/** Whether an address is for programs that watch the website: it must answer when the website cannot start. */
export function isSystemPath(pathname: string): boolean {
  return SYSTEM_PATHS.has(pathname)
}

/** Says this process answers requests, and nothing about what it needs. */
export function upResponse(): Response {
  return Response.json({ status: HealthState.Ok })
}

export function readinessResponse(health: Health): Response {
  return Response.json(health, {
    status: health.status === HealthState.Ok ? 200 : UNAVAILABLE_STATUS,
  })
}
