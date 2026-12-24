import { ZodError } from 'zod'

import { describeFailure } from '../http/client-error.ts'
import type { Logger } from '../http/logger.ts'
import { isAppError } from '../errors.ts'

const MOST_ISSUES = 5
/** From here on a status says that the server went wrong, and not who asked. */
const FIRST_OWN_STATUS = 500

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
): { message: string; isOurs: boolean } {
  const { message, status } = describeFailure(error, logger, context)
  const isOurs = status >= FIRST_OWN_STATUS
  const issues = isAppError(error) ? issuesBehind(error) : []
  if (issues.length === 0) return { message, isOurs }
  return { message: `${message} (${issues.join('; ')})`, isOurs }
}
