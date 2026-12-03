/**
 * Draws one picture at a time for each document or workflow, so the engine
 * is never asked for pictures nobody will see (section 11 of the browser
 * preview to-do). A draw asked for while another of the same picture runs
 * waits for it, and is never started if it is dropped (its signal aborts)
 * while it waits; each change drops the draw before it, so only the latest
 * is drawn. Without this every pointer move of a stroke was drawn in turn,
 * and the canvas fell seconds behind the pen.
 */
export class LatestDraw {
  readonly #running = new Map<string, Promise<unknown>>()

  run<T>(
    id: string,
    signal: AbortSignal,
    draw: () => Promise<T>,
  ): Promise<T | undefined> {
    const before = this.#running.get(id)
    const drawn =
      before === undefined
        ? this.#start(signal, draw)
        : before.then(
            () => this.#start(signal, draw),
            () => this.#start(signal, draw),
          )
    this.#running.set(id, drawn)
    const forget = (): void => {
      if (this.#running.get(id) === drawn) this.#running.delete(id)
    }
    drawn.then(forget, forget)
    return drawn
  }

  #start<T>(
    signal: AbortSignal,
    draw: () => Promise<T>,
  ): Promise<T | undefined> {
    if (signal.aborted) return Promise.resolve(undefined)
    try {
      return draw()
    } catch (error) {
      return Promise.reject(error)
    }
  }
}
