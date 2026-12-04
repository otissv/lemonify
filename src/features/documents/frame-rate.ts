/** How far back the frame rate looks. */
export const FRAME_RATE_WINDOW_MS = 1000

/** Counts the pictures shown, to say how many were shown in the last second. */
export class FrameRateMeter {
  readonly #times: number[] = []

  /** Notes a picture shown at `time`, in milliseconds. */
  record(time: number): void {
    this.#times.push(time)
    this.#forgetBefore(time - FRAME_RATE_WINDOW_MS)
  }

  /** The pictures shown in the second up to `now`. */
  rate(now: number): number {
    this.#forgetBefore(now - FRAME_RATE_WINDOW_MS)
    return this.#times.length
  }

  #forgetBefore(oldest: number): void {
    const firstKept = this.#times.findIndex((time) => time > oldest)
    this.#times.splice(0, firstKept === -1 ? this.#times.length : firstKept)
  }
}
