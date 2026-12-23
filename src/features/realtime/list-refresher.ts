export type ListRefresher = {
  /** Reads the lists again. Asks that arrive while one read is running share one more read. */
  request(): Promise<void>
}

/** Collapses a burst of "something changed" into as few reads as will leave the lists current. */
export function createListRefresher(
  invalidate: () => Promise<void> | void,
): ListRefresher {
  let running: Promise<void> | undefined
  let again = false

  async function run(): Promise<void> {
    do {
      again = false
      try {
        await invalidate()
      } catch {
        // The next change or reconnection reads again.
      }
    } while (again)
    running = undefined
  }

  return {
    request() {
      if (running) {
        again = true
        return running
      }
      running = run()
      return running
    },
  }
}
