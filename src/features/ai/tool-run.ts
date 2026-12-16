import { useToolRunStore } from '@/store/tool-run-store'

export interface ToolRunRequest {
  /** Which run it is: one at a time for each key. */
  key: string
  documentId: string
  /** The tool, for the console. */
  name: string
  label: string
  problemOf: (error: unknown) => string
}

export type ToolRunReport = (label: string, fraction: number) => void

const controllers = new Map<string, AbortController>()

/** Stops the run; nothing else does, so closing the tool that started it leaves it running. */
export function cancelToolRun(key: string): void {
  controllers.get(key)?.abort()
}

/** Runs `work`, keeping its progress and why it failed where any part of the page can show them; resolves whether it did what it set out to. */
export async function startToolRun(
  { key, documentId, name, label, problemOf }: ToolRunRequest,
  work: (signal: AbortSignal, report: ToolRunReport) => Promise<boolean>,
): Promise<boolean> {
  cancelToolRun(key)
  const controller = new AbortController()
  controllers.set(key, controller)
  const { setRun, setProblem } = useToolRunStore.getState()
  const current = (): boolean => controllers.get(key) === controller
  const report: ToolRunReport = (doing, fraction) => {
    if (current()) setRun(key, { documentId, label: doing, fraction })
  }
  setProblem(key, undefined)
  report(label, 0)
  try {
    const done = await work(controller.signal, report)
    return done && !controller.signal.aborted
  } catch (error) {
    if (controller.signal.aborted) return false
    console.error(`${name} failed`, error)
    setProblem(key, problemOf(error))
    return false
  } finally {
    if (current()) {
      controllers.delete(key)
      setRun(key, undefined)
    }
  }
}
