import type { Logger } from '../http/logger.ts'

export type Repeating = {
  /** Does the work without waiting; once more after this time when it is being done already. */
  now(): void
  /** Does it no more, and waits for it to end if it is being done. */
  stop(): Promise<void>
}

type RepeatOptions = {
  /** What the work is, for the log: "Checking alerts". */
  name: string
  /** The wait between one time and the next. */
  everyMs: number
  logger: Logger
  work(): Promise<void>
}

/** Does `work` again and again, never twice at once; a failure is logged and the next time comes as usual. */
export function repeat({
  name,
  everyMs,
  logger,
  work,
}: RepeatOptions): Repeating {
  let timer: ReturnType<typeof setTimeout> | undefined
  let current: Promise<void> | undefined
  let isAskedAgain = false
  let isStopped = false

  function wait(ms: number): void {
    clearTimeout(timer)
    timer = setTimeout(start, ms)
    timer.unref()
  }

  async function once(): Promise<void> {
    try {
      await work()
    } catch (error) {
      logger.error(`${name} failed`, {
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  function start(): void {
    clearTimeout(timer)
    isAskedAgain = false
    current = once().then(() => {
      current = undefined
      if (!isStopped) wait(isAskedAgain ? 0 : everyMs)
    })
  }

  wait(everyMs)
  return {
    now() {
      if (isStopped) return
      if (current === undefined) wait(0)
      else isAskedAgain = true
    },
    async stop() {
      isStopped = true
      clearTimeout(timer)
      await current
    },
  }
}
