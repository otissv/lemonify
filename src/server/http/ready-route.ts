import '@tanstack/react-start/server-only'

import { Readiness } from '../health/readiness.ts'
import { consoleLogger } from './logger.ts'
import { getRuntime } from './runtime.ts'
import { readinessResponse } from './system-routes.ts'

const readiness = new Readiness({
  start: async () => (await getRuntime()).health,
  logger: consoleLogger,
})

/** Says whether this server can do its work now. */
export async function handleReady(): Promise<Response> {
  return readinessResponse(await readiness.read())
}
