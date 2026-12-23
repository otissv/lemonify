/** The text read in a picture, with the script it was read with; empty when it has none. */
export type TextRecord = {
  sourceId: string
  script: string
  text: string
  readAt: string
}

/** The script an owner chose, and when. */
export type ChosenScript = { script: string; updatedAt: string }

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
  /** The owner's pictures not read with `script`, oldest first, at most `limit`. */
  waiting(ownerId: string, script: string, limit: number): Promise<string[]>
  countWaiting(ownerId: string, script: string): Promise<number>
  /** Every owner with a picture not read with their script, and that script. */
  ownersWaiting(defaultScript: string): Promise<OwnerWaiting[]>
  /** The script the owner chose; null when they have not chosen one. */
  scriptOf(ownerId: string): Promise<ChosenScript | null>
  /**
   * Keeps the owner's choice, if the one held is still the one made at
   * `expected` (null: there is none). Returns whether it was kept; of two made
   * on the same one, only the first is.
   */
  setScript(
    ownerId: string,
    chosen: ChosenScript,
    expected: string | null,
  ): Promise<boolean>
}
