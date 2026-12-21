/**
 * Measures how many frames per second each browser engine draws while
 * painting, by the method in docs/benchmarks.md. Run it against the dev
 * server with `pnpm bench:engine-fps`; see that page for the options.
 */
import { execFileSync } from 'node:child_process'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { chromium, firefox } from '@playwright/test'
import type { Browser, Page } from '@playwright/test'

import {
  BenchmarkBrowser,
  BenchmarkEngine,
  BenchmarkPart,
  BenchmarkOptionsError,
  parseBenchmarkOptions,
} from './engine-fps-options.ts'
import {
  BenchmarkTargetError,
  benchmarkTargets,
  drawsOnGpu,
} from './benchmark-targets.ts'
import type { BenchmarkTarget } from './benchmark-targets.ts'
import type { BenchmarkOptions } from './engine-fps-options.ts'
import { appendRun, summarise } from './engine-fps-log.ts'
import type { EngineRunRecord } from './engine-fps-log.ts'
import { checkGate } from './benchmark-gate.ts'
import type { Drags } from './benchmark-gate.ts'
import type { DragStats, StrokeStats } from './fps-stats.ts'
import { DragShape, paintDrag, paintStroke } from './paint-on-page.ts'

declare global {
  interface Window {
    /** Set by the benchmark's init script: when each picture reached the canvas, and the render worker's last status. */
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

/**
 * Firefox's preferences: draw on the GPU whatever its block list says, name
 * the real WebGL renderer instead of a generic one so the GPU check can read
 * it, and leave WebGPU off, as Firefox on Linux has it, so the editor runs
 * WebGL 2.
 */
const FIREFOX_PREFS: Readonly<Record<string, boolean>> = {
  'webgl.force-enabled': true,
  'gfx.webrender.all': true,
  'layers.acceleration.force-enabled': true,
  'webgl.sanitize-unmasked-renderer': false,
  'dom.webgpu.enabled': false,
}

const VIEWPORT = { width: 1720, height: 1325 }
const PICTURE = { width: 2400, height: 1600 }
const CANVAS_QUIET_MS = 1000
const ENGINE_START_TIMEOUT_MS = 30_000

class BenchmarkError extends Error {
  override readonly name = 'BenchmarkError'
}

interface EngineRun {
  browser: BenchmarkBrowser
  engine: BenchmarkEngine
  adapter: string
  webglRenderer: string
  animationFps: number
  strokes: StrokeStats[]
  drags: Drags
}

/**
 * Notes when each picture reaches the document's canvas, and records the
 * render worker's status, before the app loads. A picture reaches the canvas
 * in one of two ways (docs/layer-pipeline.md): a tile draws an ImageBitmap
 * read back from the engine, or the engine draws on its own canvas on the
 * page, which then says so by counting up its `data-frame` attribute. Only
 * what the canvas shows counts: not a tile out of sight under the engine's
 * canvas, nor that canvas while it is out of sight, nor a picture drawn
 * anywhere else, such as a step's small picture.
 */
function watchCanvasAndWorker(): void {
  const bench = {
    draws: [] as number[],
    status: undefined as string | undefined,
  }
  window.__engineBench = bench
  const shownOnCanvas = (element: Element): boolean =>
    element.closest('[data-slot="canvas"]') !== null &&
    element.checkVisibility({ visibilityProperty: true })
  const draw = CanvasRenderingContext2D.prototype.drawImage
  CanvasRenderingContext2D.prototype.drawImage = function (
    this: CanvasRenderingContext2D,
    ...args: unknown[]
  ): void {
    if (args[0] instanceof ImageBitmap && shownOnCanvas(this.canvas))
      bench.draws.push(performance.now())
    Reflect.apply(draw, this, args)
  }
  new MutationObserver((changes) => {
    for (const { target } of changes) {
      if (target instanceof Element && shownOnCanvas(target))
        bench.draws.push(performance.now())
    }
  }).observe(document, {
    subtree: true,
    attributes: true,
    attributeFilter: ['data-frame'],
  })
  let owner: object | null = Worker.prototype
  let handler: PropertyDescriptor | undefined
  while (owner !== null && handler === undefined) {
    handler = Object.getOwnPropertyDescriptor(owner, 'onmessage')
    if (handler === undefined) owner = Object.getPrototypeOf(owner)
  }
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
      `The browser was started for ${engine}, but the editor started ${String(status)}.`,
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
async function saveFailureScreenshot(page: Page, label: string): Promise<void> {
  const file = path.join(
    tmpdir(),
    `engine-fps-${label.replace(' ', '-')}-failure-${Date.now()}.png`,
  )
  try {
    await page.screenshot({ path: file, fullPage: true })
    process.stderr.write(`The page when the ${label} run failed: ${file}\n`)
  } catch (error) {
    process.stderr.write(
      `Could not save a screenshot of the failed ${label} run: ${String(error)}\n`,
    )
  }
}

async function measureDrag(
  page: Page,
  label: string,
  shape: DragShape,
  seconds: number,
): Promise<DragStats> {
  process.stderr.write(`${label} ${shape} drag of ${seconds} s…\n`)
  const drag = await paintDrag(page, shape, seconds)
  process.stderr.write(
    `${label} ${shape} drag: ${drag.fps} fps, worst second ${drag.worstSecondFps} fps\n`,
  )
  return drag
}

async function runEngine(
  browser: Browser,
  target: BenchmarkTarget,
  options: BenchmarkOptions,
): Promise<EngineRun> {
  const { engine } = target
  const label = targetLabel(target)
  const context = await browser.newContext({ viewport: VIEWPORT })
  let failurePage: Page | undefined
  try {
    await context.addInitScript(watchCanvasAndWorker)
    const page = await context.newPage()
    failurePage = page
    await signIn(page, options)
    const name = `engine-fps-${target.browser}-${engine}-${Date.now()}`
    await openNewDocument(page, options, name)
    await waitForEngine(page, engine)
    await chooseBrush(page, name)
    const gpu = await describeGpu(page)
    if (!drawsOnGpu(gpu.webglRenderer)) {
      throw new BenchmarkError(
        `${label} does not draw on the GPU: its WebGL renderer is "${gpu.webglRenderer}".`,
      )
    }
    const runs = (part: BenchmarkPart): boolean => options.parts.includes(part)
    const strokes: StrokeStats[] = []
    const strokeCount = runs(BenchmarkPart.Strokes) ? options.strokes : 0
    for (let stroke = 0; stroke < strokeCount; stroke++) {
      const stats = await paintStroke(page, stroke)
      strokes.push(stats)
      process.stderr.write(
        `${label} stroke ${stroke + 1}/${options.strokes}: ${stats.fps} fps\n`,
      )
    }
    const drags: Drags = {}
    if (runs(BenchmarkPart.Spread)) {
      drags.spread = await measureDrag(
        page,
        label,
        DragShape.Spread,
        options.dragSeconds,
      )
    }
    if (runs(BenchmarkPart.Scribble)) {
      drags.scribble = await measureDrag(
        page,
        label,
        DragShape.Scribble,
        options.dragSeconds,
      )
    }
    return { ...target, ...gpu, strokes, drags }
  } catch (error) {
    if (failurePage !== undefined)
      await saveFailureScreenshot(failurePage, label)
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

function targetLabel(target: BenchmarkTarget): string {
  return `${target.browser} ${target.engine}`
}

/** Starts the browser for a target, and gives what it was started with, for the log. */
async function launchTarget(
  target: BenchmarkTarget,
  options: BenchmarkOptions,
): Promise<{ browser: Browser; browserArgs: string[] }> {
  if (target.browser === BenchmarkBrowser.Firefox) {
    const browser = await firefox.launch({
      headless: options.headless,
      firefoxUserPrefs: { ...FIREFOX_PREFS },
    })
    const browserArgs: string[] = []
    for (const [name, value] of Object.entries(FIREFOX_PREFS)) {
      browserArgs.push(`${name}=${String(value)}`)
    }
    return { browser, browserArgs }
  }
  const browserArgs = [...ENGINE_ARGS[target.engine]]
  const browser = await chromium.launch({
    executablePath: options.chromiumPath,
    headless: options.headless,
    args: browserArgs,
  })
  return { browser, browserArgs }
}

async function main(): Promise<void> {
  const options = parseBenchmarkOptions(process.argv.slice(2), process.env)
  const targets = benchmarkTargets(options.browsers, options.engines)
  const commit = currentCommit()
  const summaries: string[] = []
  const failed: string[] = []
  for (const target of targets) {
    const { browser, browserArgs } = await launchTarget(target, options)
    try {
      const run = await runEngine(browser, target, options)
      const record: EngineRunRecord = {
        at: new Date().toISOString(),
        commit,
        browserArgs,
        ...run,
        gate: checkGate(run),
      }
      await appendRun(options.log, record)
      summaries.push(summarise(record))
      if (record.gate.failures.length > 0) failed.push(targetLabel(target))
    } finally {
      await browser.close()
    }
  }
  process.stdout.write(
    `${summaries.join('\n\n')}\n\nLogged to ${options.log}\n`,
  )
  if (failed.length > 0) {
    throw new BenchmarkError(
      `The frame rate gate failed for ${failed.join(', ')}: painting did not keep up with the screen.`,
    )
  }
}

main().catch((error: unknown) => {
  const known =
    error instanceof BenchmarkOptionsError ||
    error instanceof BenchmarkTargetError ||
    error instanceof BenchmarkError
  process.stderr.write(
    `${known || !(error instanceof Error) ? String(error instanceof Error ? error.message : error) : error.stack}\n`,
  )
  process.exitCode = 1
})
