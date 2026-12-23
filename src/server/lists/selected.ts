import { ConflictError } from '../errors.ts'

/** What was chosen when all were: those the request found, without the ones taken out. */
type AllBut = { except: ReadonlyArray<string>; count?: number | undefined }

/**
 * The ids a request for all of them chose. Refused when they are not as many
 * as the person saw, so nothing is done to one they never knew was there.
 * `plural` is what they are called.
 */
export function selectedIds(
  found: ReadonlyArray<string>,
  { except, count }: AllBut,
  plural: string,
): string[] {
  const left = new Set(except)
  const ids = found.filter((id) => !left.has(id))
  if (count !== undefined && count !== ids.length) {
    throw new ConflictError(
      `There are not as many ${plural} as when you chose them all. Look at them again, then choose.`,
      { code: 'selection_changed', field: 'count' },
    )
  }
  return ids
}

/** The words a search asks for; each must be found. */
export function wordsOf(text: string): string[] {
  return text.split(/\s+/).filter(Boolean)
}
