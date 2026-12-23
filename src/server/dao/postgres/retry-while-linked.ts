import { ConflictError } from '../../errors.ts'
import { isForeignKeyViolation } from './postgres-errors.ts'

const ATTEMPTS = 5

/**
 * Deletes what nothing links. A document or workflow may link one between the
 * look at what is linked and the delete, which then fails as a whole; the next
 * try sees the link. Refused with `refusal` when that keeps happening.
 */
export async function retryWhileLinked<T>(
  refusal: string,
  deleteUnlinked: () => Promise<T>,
): Promise<T> {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await deleteUnlinked()
    } catch (error) {
      if (!isForeignKeyViolation(error)) throw error
      if (attempt === ATTEMPTS) {
        throw new ConflictError(refusal, { cause: error })
      }
    }
  }
}
