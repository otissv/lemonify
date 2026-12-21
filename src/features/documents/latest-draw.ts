/** How many draws of one picture may wait for the engine's answer at once. */
const ANSWERS_AWAITED = 2

/** How long after a draw sent its request its answer counts as late, and the next draw goes ahead without it: half a frame at 60 Hz. */
export const LATE_ANSWER_MS = 8

/** A draw of a picture, told to call `sent` once it has sent the engine its request. */
export type PictureDraw<T> = (sent: () => void) => Promise<T>

interface Running {
  /** Settles once the draw has sent its request, or ended without one. */
  sent: Promise<void>
  /** Settles once the draw has ended. */
  ended: Promise<void>
  done: boolean
}

/**
 * Draws the latest picture for each document or workflow, so the engine is
 * never asked for pictures nobody will see (section 11 of the browser
 * preview to-do). A draw asked for while another of the same picture is
 * still working out its request waits until that one has sent it, and is
 * never started if it is dropped (its signal aborts) while it waits; each
 * change drops the draw before it, so only the latest is drawn. Without
 * this every pointer move of a stroke was drawn in turn, and the canvas fell
 * seconds behind the pen.
 *
 * A draw waits for the answer to the one before only while it is not late
 * (`LATE_ANSWER_MS` after its request was sent); after that it goes ahead,
 * once that request is sent: the engine draws requests in the order they
 * come, so the pictures still reach the screen in order, and a page slow to
 * take an answer, as Firefox's often is, no longer holds the next frame
 * back. Going ahead at once lost frames on Chromium's WebGL 2, whose canvas
 * showed only one of two requests that came together. At most
 * `ANSWERS_AWAITED` draws of a picture wait for answers at once.
 */
export class LatestDraw {
  readonly #running = new Map<string, Running[]>()

  run<T>(
    id: string,
    signal: AbortSignal,
    draw: PictureDraw<T>,
  ): Promise<T | undefined> {
    const before = this.#running.get(id) ?? []
    let markSent = (): void => {}
    const sent = new Promise<void>((resolve) => {
      markSent = resolve
    })
    let markEnded = (): void => {}
    const ended = new Promise<void>((resolve) => {
      markEnded = resolve
    })
    const entry: Running = { sent, ended, done: false }
    this.#running.set(id, [...before, entry])
    const last = before.at(-1)
    const drawn =
      last === undefined
        ? this.#start(signal, draw, markSent)
        : this.#ready(id, entry, last).then(() =>
            this.#start(signal, draw, markSent),
          )
    const finish = (): void => {
      entry.done = true
      markSent()
      markEnded()
      const kept = (this.#running.get(id) ?? []).filter(
        (each) => each !== entry,
      )
      if (kept.length === 0) this.#running.delete(id)
      else this.#running.set(id, kept)
    }
    drawn.then(finish, finish)
    return drawn
  }

  /** Settles once the draw before has been answered, or sent its request with its answer late, and fewer than `ANSWERS_AWAITED` draws before this one still wait for answers. */
  async #ready(id: string, entry: Running, last: Running): Promise<void> {
    await last.sent
    await Promise.race([
      last.ended,
      new Promise<void>((resolve) => {
        setTimeout(resolve, LATE_ANSWER_MS)
      }),
    ])
    for (;;) {
      const running = this.#running.get(id) ?? []
      const waiting = running
        .slice(0, running.indexOf(entry))
        .filter((each) => !each.done)
      const oldest = waiting[0]
      if (oldest === undefined || waiting.length < ANSWERS_AWAITED) return
      await oldest.ended
    }
  }

  #start<T>(
    signal: AbortSignal,
    draw: PictureDraw<T>,
    sent: () => void,
  ): Promise<T | undefined> {
    if (signal.aborted) return Promise.resolve(undefined)
    try {
      return draw(sent)
    } catch (error) {
      return Promise.reject(error)
    }
  }
}
