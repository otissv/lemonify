/**
 * Measures how many frames per second each browser engine draws while
 * painting, by the method in docs/benchmarks.md. Run it against the dev
 * server with `pnpm bench:engine-fps`; see that page for the options.
 */
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { chromium } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'

import {
  BenchmarkEngine,
  BenchmarkOptionsError,
  parseBenchmarkOptions,
} from './engine-fps-options.ts'
import type { BenchmarkOptions } from './engine-fps-options.ts'
import { appendRun, summarise } from './engine-fps-log.ts'
import type { EngineRunRecord } from './engine-fps-log.ts'
import { FRAME_JOIN_MS, framesFrom, strokeStats } from './fps-stats.ts'
import type { StrokeStats } from './fps-stats.ts'

declare global {
  interface Window {
    /** Set by the benchmark's init script: when the canvas drew each ImageBitmap, and the render worker's last status. */
    __engineBench?: { draws: number[]; status: string | undefined }
  }
}

/**
 * Chromium's flags for each engine. With none, Chromium on Linux gives no
 * WebGPU adapter, so the editor falls back to WebGL 2. The WebGPU flags turn
 * WebGPU on through Vulkan and make the low-power GPU the default adapter, so
 * on a machine with an integrated and a discrete GPU both engines run on the
 * integrated one (docs/benchmarks.md).
 */
const ENGINE_ARGS: Readonly<Record<BenchmarkEngine, ReadonlyArray<string>>> = {
  [BenchmarkEngine.WebGl2]: [],
  [BenchmarkEngine.WebGpu]: [
    '--enable-unsafe-webgpu',
    '--enable-features=Vulkan,WebGPU',
    '--ignore-gpu-blocklist',
    '--use-webgpu-power-preference=default-low-power',
  ],
}

const VIEWPORT = { width: 1720, height: 1325 }
const PICTURE = { width: 2400, height: 1600 }
const STROKE_MOVES = 160
const SETTLE_WAIT_MS = 1500
const CANVAS_QUIET_MS = 1000
const ENGINE_START_TIMEOUT_MS = 30_000

class BenchmarkError extends Error {
  override readonly name = 'BenchmarkError'
}

interface EngineRun {
  engine: BenchmarkEngine
  adapter: string
  webglRenderer: string
  animationFps: number
  strokes: StrokeStats[]
}

/** Counts the canvas's ImageBitmap draws and records the render worker's status, before the app loads. */
function watchCanvasAndWorker(): void {
  const bench = {
    draws: [] as number[],
    status: undefined as string | undefined,
  }
  window.__engineBench = bench
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (
    this: CanvasRenderingContext2D,
    ...args: unknown[]
  ): void {
    if (args[0] instanceof ImageBitmap) bench.draws.push(performance.now())
    Reflect.apply(draw, this, args)
  }
  const handler = Object.getOwnPropertyDescriptor(Worker.prototype, 'onmessage')
  if (handler?.set === undefined || handler.get === undefined) return
  const { get, set } = handler
  Object.defineProperty(Worker.prototype, 'onmessage', {
    configurable: true,
    get(this: Worker) {
      return get.call(this)
    },
    set(this: Worker, listener: ((event: MessageEvent) => void) | null) {
      set.call(this, (event: MessageEvent) => {
        const data: unknown = event.data
        if (
          typeof data === 'object' &&
          data !== null &&
          'type' in data &&
          data.type === 'status' &&
          'status' in data &&
          typeof data.status === 'string'
        ) {
          bench.status = data.status
        }
        listener?.call(this, event)
      })
    },
  })
}

async function signIn(page: Page, options: BenchmarkOptions): Promise<void> {
  const account = { email: options.email, password: options.password }
  const signedIn = await page.request.post(
    `${options.url}/api/auth/sign-in/email`,
    { data: account },
  )
  if (signedIn.ok()) return
  const signedUp = await page.request.post(
    `${options.url}/api/auth/sign-up/email`,
    {
      data: { ...account, name: 'Engine benchmark' },
    },
  )
  if (!signedUp.ok()) {
    throw new BenchmarkError(
      `Could not sign in or sign up as ${options.email}: the server answered ${signedUp.status()}.`,
    )
  }
}

/** Uploads a gradient picture from the library page, which opens it as a new document. */
async function openNewDocument(
  page: Page,
  options: BenchmarkOptions,
  name: string,
): Promise<void> {
  await page.goto(`${options.url}/library`)
  // The upload input does nothing until the page's scripts have loaded and hydrated it.
  await page.waitForLoadState('networkidle')
  const base64 = await page.evaluate(
    ({ width, height, unique }) => {
      const canvas = document.createElement('canvas')
      canvas.width = width
      canvas.height = height
      const context = canvas.getContext('2d')
      if (context === null)
        throw new Error(
          'This browser has no 2D canvas to draw the test picture.',
        )
      const gradient = context.createLinearGradient(0, 0, width, height)
      gradient.addColorStop(0, '#f4c430')
      gradient.addColorStop(1, '#2a6f97')
      context.fillStyle = gradient
      context.fillRect(0, 0, width, height)
      // The library keeps one copy of a picture and names the document after it,
      // so each run's picture differs by one pixel to get a document of its own.
      context.fillStyle = `#${(unique % 0xffffff).toString(16).padStart(6, '0')}`
      context.fillRect(0, 0, 1, 1)
      return canvas.toDataURL('image/png').split(',')[1] ?? ''
    },
    { ...PICTURE, unique: Date.now() },
  )
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: `${name}.png`,
      mimeType: 'image/png',
      buffer: Buffer.from(base64, 'base64'),
    })
  await page.waitForURL(/\/documents\//)
}

async function waitForEngine(
  page: Page,
  engine: BenchmarkEngine,
): Promise<void> {
  const started = await page.waitForFunction(
    () => {
      const status = window.__engineBench?.status
      return status === undefined || status === 'starting' ? false : status
    },
    undefined,
    { timeout: ENGINE_START_TIMEOUT_MS },
  )
  const status = await started.jsonValue()
  if (status !== engine) {
    throw new BenchmarkError(
      `Chromium was started for ${engine}, but the editor started ${String(status)}.`,
    )
  }
}

async function chooseBrush(page: Page, name: string): Promise<void> {
  const layer = page.getByText(`${name}.png`, { exact: true })
  const showSteps = page.getByRole('button', { name: `Show steps of ${name}` })
  await layer.or(showSteps).first().waitFor()
  if (!(await layer.isVisible())) await showSteps.click()
  await layer.click()
  // Playwright waits for the Brush to be enabled, which it is once the layer is selected.
  await page.getByRole('button', { name: 'Brush' }).click()
  await page.getByRole('button', { name: 'Brush', pressed: true }).waitFor()
  await waitForCanvasIdle(page)
}

/**
 * Waits until the canvas has drawn nothing for a while, so the first stroke
 * does not start while the document's picture is still arriving.
 */
async function waitForCanvasIdle(page: Page): Promise<void> {
  await page.waitForFunction(
    (quietMs) => {
      const last = window.__engineBench?.draws.at(-1)
      return last !== undefined && performance.now() - last > quietMs
    },
    CANVAS_QUIET_MS,
    { timeout: ENGINE_START_TIMEOUT_MS },
  )
}

/** One stroke of synthetic pointer moves, one per animation frame, left of the floating tools panel. */
async function paintStroke(page: Page, stroke: number): Promise<StrokeStats> {
  const timing = await page.evaluate(
    async ({ stroke, moves, settleWaitMs }) => {
      const bench = window.__engineBench
      if (bench === undefined)
        throw new Error('The benchmark init script did not run.')
      bench.draws = []
      const startX = 100
      const y0 = 300 + (stroke % 20) * 35
      const target = document.elementFromPoint(startX, y0)
      if (target === null)
        throw new Error(`Nothing on the page at ${startX}, ${y0} to paint on.`)
      const send = (type: string, x: number, y: number): void => {
        target.dispatchEvent(
          new PointerEvent(type, {
            bubbles: true,
            cancelable: true,
            composed: true,
            pointerId: 1,
            pointerType: 'mouse',
            isPrimary: true,
            clientX: x,
            clientY: y,
            buttons: type === 'pointerup' ? 0 : 1,
            button: 0,
            pressure: type === 'pointerup' ? 0 : 0.5,
          }),
        )
      }
      send('pointerdown', startX, y0)
      const start = performance.now()
      await new Promise<void>((done) => {
        let move = 0
        const next = (): void => {
          move++
          send('pointermove', startX + move * 5, y0 + Math.sin(move / 8) * 25)
          if (move < moves) requestAnimationFrame(next)
          else done()
        }
        requestAnimationFrame(next)
      })
      const end = performance.now()
      send('pointerup', startX + moves * 5, y0)
      await new Promise((resolve) => setTimeout(resolve, settleWaitMs))
      return { draws: bench.draws, start, end }
    },
    { stroke, moves: STROKE_MOVES, settleWaitMs: SETTLE_WAIT_MS },
  )
  return strokeStats({
    frames: framesFrom(timing.draws, FRAME_JOIN_MS),
    start: timing.start,
    end: timing.end,
  })
}

async function describeGpu(
  page: Page,
): Promise<{ adapter: string; webglRenderer: string; animationFps: number }> {
  return page.evaluate(async () => {
    const adapter =
      navigator.gpu === undefined ? null : await navigator.gpu.requestAdapter()
    const gl = document.createElement('canvas').getContext('webgl2')
    const info = gl?.getExtension('WEBGL_debug_renderer_info')
    const animationFps = await new Promise<number>((resolve) => {
      let frames = 0
      const began = performance.now()
      const count = (): void => {
        frames++
        if (performance.now() - began < 1000) requestAnimationFrame(count)
        else resolve(frames)
      }
      requestAnimationFrame(count)
    })
    return {
      adapter:
        adapter === null
          ? 'none'
          : `${adapter.info.vendor} ${adapter.info.architecture}`,
      webglRenderer:
        gl === null || info === undefined || info === null
          ? 'none'
          : String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)),
      animationFps,
    }
  })
}

/** Saves what the page showed when a run failed, and says where, so the failure can be seen. */
async function saveFailureScreenshot(
  page: Page,
  engine: BenchmarkEngine,
): Promise<void> {
  const file = path.join(
    tmpdir(),
    `engine-fps-${engine}-failure-${Date.now()}.png`,
  )
  try {
    await page.screenshot({ path: file, fullPage: true })
    process.stderr.write(`The page when the ${engine} run failed: ${file}\n`)
  } catch (error) {
    process.stderr.write(
      `Could not save a screenshot of the failed ${engine} run: ${String(error)}\n`,
    )
  }
}

async function runEngine(
  browser: Browser,
  engine: BenchmarkEngine,
  options: BenchmarkOptions,
): Promise<EngineRun> {
  const context = await browser.newContext({ viewport: VIEWPORT })
  let failurePage: Page | undefined
  try {
    await context.addInitScript(watchCanvasAndWorker)
    const page = await context.newPage()
    failurePage = page
    await signIn(page, options)
    const name = `engine-fps-${engine}-${Date.now()}`
    await openNewDocument(page, options, name)
    await waitForEngine(page, engine)
    await chooseBrush(page, name)
    const strokes: StrokeStats[] = []
    for (let stroke = 0; stroke < options.strokes; stroke++) {
      const stats = await paintStroke(page, stroke)
      strokes.push(stats)
      process.stderr.write(
        `${engine} stroke ${stroke + 1}/${options.strokes}: ${stats.fps} fps\n`,
      )
    }
    return { engine, ...(await describeGpu(page)), strokes }
  } catch (error) {
    if (failurePage !== undefined)
      await saveFailureScreenshot(failurePage, engine)
    throw error
  } finally {
    await context.close()
  }
}

function currentCommit(): string {
  return execFileSync('git', ['rev-parse', '--short', 'HEAD'], {
    encoding: 'utf8',
  }).trim()
}

async function main(): Promise<void> {
  const options = parseBenchmarkOptions(process.argv.slice(2), process.env)
  const commit = currentCommit()
  const summaries: string[] = []
  for (const engine of options.engines) {
    const chromiumArgs = [...ENGINE_ARGS[engine]]
    const browser = await chromium.launch({
      executablePath: options.executablePath,
      headless: options.headless,
      args: chromiumArgs,
    })
    try {
      const run = await runEngine(browser, engine, options)
      const record: EngineRunRecord = {
        at: new Date().toISOString(),
        commit,
        chromiumArgs,
        ...run,
      }
      await appendRun(options.log, record)
      summaries.push(summarise(record))
    } finally {
      await browser.close()
    }
  }
  process.stdout.write(
    `${summaries.join('\n\n')}\n\nLogged to ${options.log}\n`,
  )
}

main().catch((error: unknown) => {
  const known =
    error instanceof BenchmarkOptionsError || error instanceof BenchmarkError
  process.stderr.write(
    `${known || !(error instanceof Error) ? String(error instanceof Error ? error.message : error) : error.stack}\n`,
  )
  process.exitCode = 1
})
