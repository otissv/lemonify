import { parseArgs } from 'node:util'

import { z } from 'zod'

/** The browsers the benchmark can start. */
export const BenchmarkBrowser = {
  Chromium: 'chromium',
  Firefox: 'firefox',
} as const
export type BenchmarkBrowser =
  (typeof BenchmarkBrowser)[keyof typeof BenchmarkBrowser]

/** The browser engines the benchmark can ask a browser to run. */
export const BenchmarkEngine = { WebGl2: 'webgl2', WebGpu: 'webgpu' } as const
export type BenchmarkEngine =
  (typeof BenchmarkEngine)[keyof typeof BenchmarkEngine]

/** The parts of a run: the short strokes, then the two long drags. */
export const BenchmarkPart = {
  Strokes: 'strokes',
  Spread: 'spread',
  Scribble: 'scribble',
} as const
export type BenchmarkPart = (typeof BenchmarkPart)[keyof typeof BenchmarkPart]

const ALL_PARTS: ReadonlyArray<BenchmarkPart> = Object.values(BenchmarkPart)

const DEFAULT_STROKES = 30
const DEFAULT_DRAG_SECONDS = 30

const optionsSchema = z.object({
  browsers: z.array(
    z.enum([BenchmarkBrowser.Chromium, BenchmarkBrowser.Firefox], {
      error: '--browser must be chromium, firefox or both',
    }),
  ),
  engines: z.array(
    z.enum([BenchmarkEngine.WebGl2, BenchmarkEngine.WebGpu], {
      error: '--engine must be webgl2, webgpu or both',
    }),
  ),
  parts: z
    .array(
      z.enum(ALL_PARTS, {
        error: '--run must name strokes, spread or scribble, comma separated',
      }),
    )
    .min(1, '--run must name at least one part'),
  strokes: z.coerce
    .number({ error: '--strokes must be a number' })
    .int('--strokes must be a whole number')
    .positive('--strokes must be at least 1'),
  dragSeconds: z.coerce
    .number({ error: '--drag-seconds must be a number of seconds' })
    .positive('--drag-seconds must be more than 0'),
  url: z.url('--url must be a URL'),
  chromiumPath: z.string().min(1, '--chromium must name the Chromium to run'),
  headless: z.boolean(),
  log: z.string().min(1, '--log must name the file to keep the runs in'),
  email: z.email(
    'LEMONIFY_BENCH_EMAIL must be the email of the account to sign in with',
  ),
  password: z
    .string({
      error: 'LEMONIFY_BENCH_PASSWORD must be the password of that account',
    })
    .min(1, 'LEMONIFY_BENCH_PASSWORD must not be empty'),
})

export type BenchmarkOptions = z.infer<typeof optionsSchema>

export class BenchmarkOptionsError extends Error {
  override readonly name = 'BenchmarkOptionsError'
}

function browsersFor(browser: string): string[] {
  if (browser === 'both')
    return [BenchmarkBrowser.Chromium, BenchmarkBrowser.Firefox]
  return [browser]
}

function enginesFor(engine: string): string[] {
  if (engine === 'both') return [BenchmarkEngine.WebGl2, BenchmarkEngine.WebGpu]
  return [engine]
}

/** The parts named, each once, in the order a run paints them. */
function partsFor(run: string): string[] {
  const named = new Set(run.split(',').map((part) => part.trim()))
  const parts: string[] = []
  for (const part of ALL_PARTS) if (named.delete(part)) parts.push(part)
  return [...parts, ...named]
}

/** Reads the command line and the account to sign in with from the environment. */
export function parseBenchmarkOptions(
  args: ReadonlyArray<string>,
  env: Readonly<Record<string, string | undefined>>,
): BenchmarkOptions {
  const { values } = parseArgs({
    args: [...args],
    options: {
      browser: { type: 'string', default: 'both' },
      engine: { type: 'string', default: 'both' },
      run: { type: 'string', default: ALL_PARTS.join(',') },
      strokes: { type: 'string', default: String(DEFAULT_STROKES) },
      'drag-seconds': { type: 'string', default: String(DEFAULT_DRAG_SECONDS) },
      url: { type: 'string', default: 'http://localhost:4000' },
      chromium: { type: 'string', default: '/usr/bin/chromium' },
      headless: { type: 'boolean', default: false },
      log: { type: 'string', default: 'benchmarks/engine-fps.jsonl' },
    },
  })
  const parsed = optionsSchema.safeParse({
    browsers: browsersFor(values.browser),
    engines: enginesFor(values.engine),
    parts: partsFor(values.run),
    strokes: values.strokes,
    dragSeconds: values['drag-seconds'],
    url: values.url,
    chromiumPath: values.chromium,
    headless: values.headless,
    log: values.log,
    email: env.LEMONIFY_BENCH_EMAIL,
    password: env.LEMONIFY_BENCH_PASSWORD,
  })
  if (!parsed.success) {
    throw new BenchmarkOptionsError(
      parsed.error.issues.map((issue) => issue.message).join('; '),
    )
  }
  return parsed.data
}
