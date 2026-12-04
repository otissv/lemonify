import { BenchmarkBrowser, BenchmarkEngine } from './engine-fps-options.ts'

/** One browser running one engine: one run of the benchmark. */
export interface BenchmarkTarget {
  browser: BenchmarkBrowser
  engine: BenchmarkEngine
}

export class BenchmarkTargetError extends Error {
  override readonly name = 'BenchmarkTargetError'
}

/** The engines each browser can run on Linux: Firefox has no WebGPU there. */
const ENGINES_OF: Readonly<
  Record<BenchmarkBrowser, ReadonlySet<BenchmarkEngine>>
> = {
  [BenchmarkBrowser.Chromium]: new Set([
    BenchmarkEngine.WebGl2,
    BenchmarkEngine.WebGpu,
  ]),
  [BenchmarkBrowser.Firefox]: new Set([BenchmarkEngine.WebGl2]),
}

/** Every browser and engine asked for that can run together, Chromium first. */
export function benchmarkTargets(
  browsers: ReadonlyArray<BenchmarkBrowser>,
  engines: ReadonlyArray<BenchmarkEngine>,
): BenchmarkTarget[] {
  const targets: BenchmarkTarget[] = []
  for (const browser of browsers) {
    for (const engine of engines) {
      if (ENGINES_OF[browser].has(engine)) targets.push({ browser, engine })
    }
  }
  if (targets.length === 0) {
    throw new BenchmarkTargetError(
      `Nothing to run: ${browsers.join(' and ')} cannot run ${engines.join(' or ')}. Firefox has no WebGPU on Linux.`,
    )
  }
  return targets
}

/** Names of renderers that draw without the GPU, or hide which GPU they use. */
const NOT_A_GPU = [
  /swiftshader/i,
  /llvmpipe/i,
  /software/i,
  /or similar/i,
  /^none$/i,
]

/**
 * Whether the WebGL renderer the browser names is a real GPU. A software
 * renderer measures the CPU rather than the engines, and a generic name such
 * as Firefox's "…, or similar" hides which GPU drew.
 */
export function drawsOnGpu(renderer: string): boolean {
  return !NOT_A_GPU.some((pattern) => pattern.test(renderer))
}
