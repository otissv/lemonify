/** A picture and how close it is to what was searched for: the cosine of the angle between their numbers, 1 at best. */
export type PictureScore = { sourceId: string; score: number }

/**
 * The numbers search by meaning compares, one set per picture and model
 * (AI tools decision 79), deleted with the picture. Numbers are of unit
 * length, so the score of two is their dot product.
 */
export interface SearchDao {
  /**
   * Keeps a picture's numbers under the model, or that the model could not
   * read it (`null`). Numbers already kept stay. False when the picture is
   * gone, so nothing was kept.
   */
  put(
    sourceId: string,
    model: string,
    numbers: Float32Array | null,
    createdAt: string,
  ): Promise<boolean>
  /** Whether the picture has a row under the model, numbers or not. */
  has(sourceId: string, model: string): Promise<boolean>
  /** The picture's numbers under the model; null when there are none. */
  numbersOf(sourceId: string, model: string): Promise<Float32Array | null>
  /** The owner's pictures with no row under the model, oldest first, at most `limit`. */
  waiting(ownerId: string, model: string, limit: number): Promise<string[]>
  countWaiting(ownerId: string, model: string): Promise<number>
  /** Every owner with a picture waiting under the model. */
  ownersWaiting(model: string): Promise<string[]>
  /** The owner's pictures nearest the numbers, best first, at most `limit`, leaving out `except`. */
  nearest(
    ownerId: string,
    model: string,
    numbers: Float32Array,
    limit: number,
    except?: string,
  ): Promise<PictureScore[]>
}
