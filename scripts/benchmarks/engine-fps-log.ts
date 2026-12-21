import { appendFile, mkdir, readFile } from 'node:fs/promises'
import path from 'node:path'

import { z } from 'zod'

import { BenchmarkBrowser, BenchmarkEngine } from './engine-fps-options.ts'
import { gateResultSchema } from './benchmark-gate.ts'
import { dragStatsSchema, strokeStatsSchema } from './fps-stats.ts'
import type { DragStats } from './fps-stats.ts'

/** One engine's run, as one line of the benchmark's log. */
export const engineRunRecordSchema = z.object({
  /** When the run finished, as an ISO date and time. */
  at: z.iso.datetime(),
  commit: z.string().min(1),
  browser: z.enum([BenchmarkBrowser.Chromium, BenchmarkBrowser.Firefox]),
  engine: z.enum([BenchmarkEngine.WebGl2, BenchmarkEngine.WebGpu]),
  /** The flags the browser was started with, or for Firefox the preferences it was given. */
  browserArgs: z.array(z.string()),
  adapter: z.string(),
  webglRenderer: z.string(),
  animationFps: z.number().nonnegative(),
  strokes: z.array(strokeStatsSchema),
  /** The long drags after the strokes: one across the picture, one scribbling over a small patch; a run asked for only some parts (`--run`) has only those. */
  drags: z.object({
    spread: dragStatsSchema.optional(),
    scribble: dragStatsSchema.optional(),
  }),
  gate: gateResultSchema,
})

export type EngineRunRecord = z.infer<typeof engineRunRecordSchema>

export class BenchmarkLogError extends Error {
  override readonly name = 'BenchmarkLogError'
}

/** Adds a run to the end of the log, making the log and its folder when there are none. */
export async function appendRun(
  logPath: string,
  run: EngineRunRecord,
): Promise<void> {
  await mkdir(path.dirname(logPath), { recursive: true })
  await appendFile(
    logPath,
    `${JSON.stringify(engineRunRecordSchema.parse(run))}\n`,
  )
}

function isMissing(error: unknown): boolean {
  return error instanceof Error && 'code' in error && error.code === 'ENOENT'
}

/** Every run in the log, oldest first. */
export async function readRuns(logPath: string): Promise<EngineRunRecord[]> {
  let text: string
  try {
    text = await readFile(logPath, 'utf8')
  } catch (error) {
    if (isMissing(error)) return []
    throw error
  }
  const runs: EngineRunRecord[] = []
  const lines = text.split('\n')
  for (const [index, line] of lines.entries()) {
    if (line.trim() === '') continue
    const parsed = engineRunRecordSchema.safeParse(JSON.parse(line))
    if (!parsed.success) {
      throw new BenchmarkLogError(
        `${logPath} line ${index + 1} is not a benchmark run: ${parsed.error.message}`,
      )
    }
    runs.push(parsed.data)
  }
  return runs
}

function median(values: ReadonlyArray<number>): number {
  const sorted = [...values].sort((a, b) => a - b)
  return sorted[sorted.length >> 1] ?? 0
}

function largest(values: ReadonlyArray<number>): number {
  let most = 0
  for (const value of values) if (value > most) most = value
  return most
}

const MS_PER_SECOND = 1000

function dragLines(label: string, drag: DragStats | undefined): string[] {
  if (drag === undefined) return []
  return [dragLine(label, drag)]
}

function dragLine(label: string, drag: DragStats): string {
  return `  ${label} ${Math.round(drag.strokeMs / MS_PER_SECOND)} s, ${drag.fps} fps, worst second ${drag.worstSecondFps} fps`
}

function gateLines(run: EngineRunRecord): string[] {
  const { minimumFps, failures } = run.gate
  if (failures.length === 0)
    return [`  gate             passed, needs ${minimumFps} fps`]
  return [
    `  gate             FAILED, needs ${minimumFps} fps`,
    ...failures.map((failure) => `    ${failure}`),
  ]
}

/** A few lines saying how the run went, for the console. */
export function summarise(run: EngineRunRecord): string {
  const fps: number[] = []
  const strokeTimes: number[] = []
  const settles: number[] = []
  for (const stroke of run.strokes) {
    fps.push(stroke.fps)
    strokeTimes.push(stroke.strokeMs)
    if (stroke.settleMs !== null) settles.push(stroke.settleMs)
  }
  const strokeLines =
    run.strokes.length === 0
      ? []
      : [
          `  strokes          ${run.strokes.length}`,
          `  first stroke     ${fps[0] ?? 0} fps`,
          `  last stroke      ${fps.at(-1) ?? 0} fps`,
          `  median           ${median(fps)} fps`,
          `  slowest stroke   ${largest(strokeTimes)} ms`,
          `  longest settle   ${largest(settles)} ms`,
        ]
  return [
    `${run.browser} ${run.engine} on ${run.adapter} (WebGL: ${run.webglRenderer}), commit ${run.commit}, ${run.at}`,
    ...strokeLines,
    `  page animation   ${run.animationFps} fps`,
    ...dragLines('spread drag     ', run.drags.spread),
    ...dragLines('scribble drag   ', run.drags.scribble),
    ...gateLines(run),
  ].join('\n')
}
