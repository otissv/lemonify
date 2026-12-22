import { AsyncLocalStorage } from 'node:async_hooks'

const output = new AsyncLocalStorage<string[]>()
const print = console.log

console.log = (...values: unknown[]): void => {
  const lines = output.getStore()
  if (lines === undefined) print(...values)
  else lines.push(values.map(String).join(' '))
}

/**
 * Runs a command and gives back what it printed, and only it: a command that
 * an earlier, timed-out test left running prints into its own output, not into
 * the next test's.
 */
export function outputOf(command: () => Promise<void>): Promise<string> {
  const lines: string[] = []
  return output.run(lines, async () => {
    await command()
    return lines.join('\n')
  })
}
