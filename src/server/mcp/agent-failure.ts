import { ZodError } from 'zod'

import { describeFailure } from '../http/client-error.ts'
import type { Logger } from '../http/logger.ts'
import { isAppError } from '../errors.ts'

const MOST_ISSUES = 5

/** What a schema refused, by the place of each value. A person is spared Zod's own wording; an agent puts its input right with it. */
function issuesBehind(error: unknown): string[] {
  let behind = error
  while (behind instanceof Error && !(behind instanceof ZodError)) {
    behind = behind.cause
  }
  if (!(behind instanceof ZodError)) return []
  const issues: string[] = []
  for (const { path, message } of behind.issues.slice(0, MOST_ISSUES)) {
    issues.push(`${path.map(String).join('.') || 'input'}: ${message}`)
  }
  return issues
}

/** A failure in words for an agent: a deliberate one with its reason and the values that were wrong, any other in general terms with its detail in the log. */
export function agentFailure(
  error: unknown,
  logger: Logger,
  context: { tool: string; agentId: string },
): string {
  const { message } = describeFailure(error, logger, context)
  const issues = isAppError(error) ? issuesBehind(error) : []
  return issues.length === 0 ? message : `${message} (${issues.join('; ')})`
}
