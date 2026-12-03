import { afterEach, describe, expect, it } from 'vitest'

import { EngineHost } from '@/features/render-engine/engine-host'
import {
  EngineStatus,
  RenderEngineKind,
} from '@/features/render-engine/engine-kind'
import { ENGINE_FACTORIES } from '@/features/render-engine/engine-factories'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { RenderProgram } from '@/features/render-engine/programs'
import type {
  Renderer,
  RendererFactory,
} from '@/features/render-engine/renderer'
import { countCanvasResizes } from '@/features/render-engine/testing/browser/canvas-resizes'
import {
  enginesUnderTest,
  expectedEngine,
  loseDevice,
  waitFor,
} from '@/features/render-engine/testing/browser/engines-under-test'
import { server } from 'vitest/browser'

const FILL: RenderRequest = {
  nodes: [
    {
      kind: RenderNodeKind.Pass,
      key: 'fill',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [0, 1, 0, 1],
      width: 2,
      height: 2,
    },
  ],
  targets: ['fill'],
}

/** The real factories, keeping every renderer they make and failing once told to. */
class Watched implements RendererFactory {
  readonly made: Renderer[] = []
  failing = false

  constructor(private readonly inner: RendererFactory) {}

  get kind(): RenderEngineKind {
    return this.inner.kind
  }

  async create(): Promise<Renderer | undefined> {
    if (this.failing) return undefined
    const renderer = await this.inner.create()
    if (renderer !== undefined) this.made.push(renderer)
    return renderer
  }

  get last(): Renderer {
    const renderer = this.made.at(-1)
    if (renderer === undefined) throw new Error('Nothing made.')
    return renderer
  }
}

let hosts: EngineHost[] = []

afterEach(() => {
  for (const host of hosts) host.stop()
  hosts = []
})

function makeHost(factories: ReadonlyArray<RendererFactory>): {
  host: EngineHost
  statuses: EngineStatus[]
} {
  const statuses: EngineStatus[] = []
  const host = new EngineHost({
    factories,
    onStatus: (status) => {
      statuses.push(status)
    },
  })
  hosts.push(host)
  return { host, statuses }
}

const GREEN = Array.from({ length: 4 }, () => [0, 255, 0, 255]).flat()

/** Closes the frames a render handed back, which these tests do not draw. */
function closeFrames(frames: ReadonlyMap<string, ImageBitmap>): void {
  for (const frame of frames.values()) frame.close()
}

describe(`picking an engine in ${server.browser}`, () => {
  it('picks the engine this browser should run (decision 15)', async () => {
    const { host } = makeHost(ENGINE_FACTORIES)
    expect(await host.start()).toBe(expectedEngine())
  })

  it('renders and reads back on the engine it picked', async () => {
    const { host } = makeHost(ENGINE_FACTORIES)
    await host.start()
    closeFrames(await host.render(FILL))
    expect(Array.from((await host.readPixels('fill')).data)).toEqual(GREEN)
  })

  it('makes a lost device or context again on the same engine', async () => {
    const factories = ENGINE_FACTORIES.map((factory) => new Watched(factory))
    const { host, statuses } = makeHost(factories)
    const picked = await host.start()
    const watched = factories.find((factory) => factory.kind === picked)
    if (watched === undefined) throw new Error('No factory for the engine.')
    closeFrames(await host.render(FILL))
    loseDevice(watched.last)
    await waitFor(() => watched.made.length === 2 && statuses.at(-1) === picked)
    closeFrames(await host.render(FILL))
    expect(Array.from((await host.readPixels('fill')).data)).toEqual(GREEN)
  })

  it('falls back to the next engine, then the server, when a lost one cannot be made again', async () => {
    const factories = ENGINE_FACTORIES.map((factory) => new Watched(factory))
    const { host, statuses } = makeHost(factories)
    await host.start()
    for (const factory of factories) {
      if (factory.made.length === 0) continue
      factory.failing = true
      const before = statuses.length
      loseDevice(factory.last)
      await waitFor(() => statuses.length >= before + 2)
    }
    const kinds = factories
      .filter((factory) => factory.made.length > 0)
      .map((factory) => factory.kind)
    expect(kinds).toEqual(
      server.browser === 'chromium'
        ? [RenderEngineKind.WebGpu, RenderEngineKind.WebGl2]
        : [RenderEngineKind.WebGl2],
    )
    expect(statuses.at(-1)).toBe(EngineStatus.Server)
  })
})

/** Fills of the sizes a screen's tiles come in: whole tiles, and the narrower and shorter ones at the picture's edges. */
function tiles(revision: number): RenderRequest {
  const sizes = [
    [256, 256],
    [256, 90],
    [70, 256],
    [70, 90],
  ] as const
  const nodes = sizes.map(([width, height], index) => ({
    kind: RenderNodeKind.Pass,
    key: `tile-${index}-${revision}`,
    program: RenderProgram.Fill,
    inputs: [],
    uniforms: [0, 1, 0, 1],
    width,
    height,
  }))
  return { nodes, targets: nodes.map(({ key }) => key) }
}

describe.each(enginesUnderTest())(
  'presenting on the $kind engine',
  (engine) => {
    it('renders tiles of different sizes again and again without resizing its canvas (decision 38)', async () => {
      const { host } = makeHost([engine.factory])
      await host.start()
      closeFrames(await host.render(tiles(0)))
      const resizes = countCanvasResizes()
      try {
        for (let revision = 1; revision <= 20; revision += 1) {
          const frames = await host.render(tiles(revision))
          expect(
            [...frames.values()].map(({ width, height }) => [width, height]),
          ).toEqual([
            [256, 256],
            [256, 90],
            [70, 256],
            [70, 90],
          ])
          closeFrames(frames)
        }
        expect(resizes.count).toBe(0)
      } finally {
        resizes.stop()
      }
    })
  },
)
