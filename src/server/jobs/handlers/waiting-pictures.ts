import type { Clock } from '../../domain/clock.ts'
import type { JobContext } from '../job-handler.ts'

/** How many waiting pictures a library job reads at a time. */
const WAITING_BATCH = 100
/** The owner's tabs are told at most this often while a library job works. */
const TELL_EVERY_MS = 1000

/** A library job's view of the owner's pictures still waiting for a model (AI tools decisions 80 and 88). */
export type WaitingPictures = {
  countWaiting(): Promise<number>
  /** The pictures still waiting, oldest first, at most `limit`. */
  waiting(limit: number): Promise<string[]>
  /** Works out one picture; false when there was nothing to do. */
  work(sourceId: string): Promise<boolean>
  /** Tells the owner's tabs that more pictures are done. */
  tell(): void
}

/**
 * Works through every picture still waiting, oldest first, a batch at a
 * time, telling the owner's tabs now and then; how many were worked out. It
 * stops when a batch is short or does nothing, so a picture that is never
 * done cannot keep it running.
 */
export async function workWaitingPictures(
  pictures: WaitingPictures,
  context: JobContext,
  clock: Clock,
): Promise<number> {
  const total = await pictures.countWaiting()
  let count = 0
  let toldAt = clock.now().getTime()
  for (;;) {
    const batch = await pictures.waiting(WAITING_BATCH)
    let progressed = false
    for (const sourceId of batch) {
      if (await pictures.work(sourceId)) {
        count += 1
        progressed = true
      }
      context.setProgress(total === 0 ? 1 : Math.min(1, count / total))
      if (clock.now().getTime() - toldAt >= TELL_EVERY_MS) {
        pictures.tell()
        toldAt = clock.now().getTime()
      }
    }
    if (batch.length < WAITING_BATCH || !progressed) break
  }
  context.setProgress(1)
  return count
}
