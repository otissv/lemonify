/** The text read in a picture, with the script it was read with; empty when it has none. */
export type TextRecord = {
  sourceId: string
  script: string
  text: string
  readAt: string
}

/** An owner with a picture not yet read with their script, and that script. */
export type OwnerWaiting = { ownerId: string; script: string }

/**
 * The text read in each library picture and the script each person reads
 * with (AI tools decisions 92 to 98). A picture waits while it has no row
 * naming its owner's script; a person with no script of their own reads with
 * the default one, which callers pass in.
 */
export interface TextDao {
  /** Keeps the text read with `script` in place of any read before. False when the picture is gone. */
  put(
    sourceId: string,
    script: string,
    text: string,
    at: string,
  ): Promise<boolean>
  find(sourceId: string): Promise<TextRecord | null>
  /** The owner's pictures' non-empty text, whichever script read it, by picture id. */
  textsOf(ownerId: string): Promise<Map<string, string>>
  /** The owner's pictures not read with `script`, oldest first, at most `limit`. */
  waiting(ownerId: string, script: string, limit: number): Promise<string[]>
  countWaiting(ownerId: string, script: string): Promise<number>
  /** Every owner with a picture not read with their script, and that script. */
  ownersWaiting(defaultScript: string): Promise<OwnerWaiting[]>
  /** The script the owner chose; null when they have not chosen one. */
  scriptOf(ownerId: string): Promise<string | null>
  setScript(ownerId: string, script: string, at: string): Promise<void>
}
