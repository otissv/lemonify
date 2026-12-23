import type { CaptionAuthor } from '@/features/sources/caption'

/** A picture's kept caption; `text` is null when the model could not write one. */
export type CaptionRecord = {
  sourceId: string
  text: string | null
  writtenBy: CaptionAuthor
  /** The model that wrote it; null for a person's caption. */
  model: string | null
  updatedAt: string
}

export enum CaptionWrite {
  Written = 'written',
  /** A person wrote another caption since. */
  OutOfDate = 'out_of_date',
  /** The picture is gone. */
  Gone = 'gone',
}

/** A picture's caption as an export's alt text (AI tools decision 90); none when it has no caption or there is no picture. */
export async function altTextOf(
  captions: Pick<CaptionDao, 'find'>,
  sourceId: string | undefined,
): Promise<string | undefined> {
  if (sourceId === undefined) return undefined
  return (await captions.find(sourceId))?.text ?? undefined
}

/**
 * Each library picture's caption (AI tools decisions 85 to 91), deleted with
 * the picture. A picture is waiting until it has a row.
 */
export interface CaptionDao {
  /**
   * Keeps the model's caption, or that it could not write one (`null`). A
   * row already kept stays, so a person's caption is never written over
   * (decision 89). False when the picture is gone.
   */
  putModel(
    sourceId: string,
    model: string,
    text: string | null,
    at: string,
  ): Promise<boolean>
  /** Keeps a person's caption in place of the model's, or of the person's own when that is still from `expected`; null expects none by a person. */
  write(
    sourceId: string,
    text: string,
    at: string,
    expected: string | null,
  ): Promise<CaptionWrite>
  find(sourceId: string): Promise<CaptionRecord | null>
  /** The owner's pictures with no row, oldest first, at most `limit`. */
  waiting(ownerId: string, limit: number): Promise<string[]>
  countWaiting(ownerId: string): Promise<number>
  /** Every owner with a picture waiting. */
  ownersWaiting(): Promise<string[]>
}
