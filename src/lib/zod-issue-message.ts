import { z } from 'zod'

const ZOD_MESSAGES = z.locales.en().localeError
const RECEIVED = ', received '

type Issue = z.core.$ZodIssue

function zodMessageOf(issue: Issue): string | undefined {
  const made = ZOD_MESSAGES?.({ ...issue, input: undefined })
  if (made === undefined || made === null) return undefined
  return typeof made === 'string' ? made : made.message
}

function beforeReceived(message: string): string {
  const at = message.indexOf(RECEIVED)
  return at === -1 ? message : message.slice(0, at)
}

/**
 * Whether Zod wrote the message itself. Its own messages describe the schema
 * ("Invalid discriminator value. Expected 'a' | 'b'") and are for logs, not
 * people. Zod leaves the input out of a finished issue, so the part of a type
 * message that names what was received is not compared.
 */
function isZodMessage(issue: Issue): boolean {
  const made = zodMessageOf(issue)
  if (made === undefined) return false
  return beforeReceived(made) === beforeReceived(issue.message)
}

/** The first message a schema wrote for people, or `fallback` when Zod wrote them all. */
export function writtenIssueMessage(
  error: z.ZodError,
  fallback: string,
): string {
  for (const issue of error.issues) {
    if (!isZodMessage(issue)) return issue.message
  }
  return fallback
}
