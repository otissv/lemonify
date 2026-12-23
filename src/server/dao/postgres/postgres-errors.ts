/** Postgres's codes for a row whose foreign key names a missing row, or a delete of a row another row still names: `foreign_key_violation`, and `restrict_violation` for `ON DELETE RESTRICT`. */
const FOREIGN_KEY_CODES: ReadonlySet<unknown> = new Set(['23503', '23001'])

const UNIQUE_CODE = '23505'

/** Whether the database refused a write because another row has the same value. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === UNIQUE_CODE
}

/** Whether the database refused a write because of a foreign key. */
export function isForeignKeyViolation(error: unknown): boolean {
  return (
    error instanceof Error &&
    'code' in error &&
    FOREIGN_KEY_CODES.has(error.code)
  )
}
