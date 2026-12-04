import { describe, expect, it, vi } from 'vitest'

import { EngineHost } from '@/features/render-engine/engine-host'
import {
  EngineStatus,
  RenderEngineKind,
} from '@/features/render-engine/engine-kind'
import {
  EngineLostError,
  EngineUnavailableError,
  RenderPlanError,
} from '@/features/render-engine/render-engine-errors'
import { ENGINE_LOSS_LIMIT } from '@/features/render-engine/render-engine-limits'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderRequest } from '@/features/render-engine/render-graph'
import { RenderProgram } from '@/features/render-engine/programs'
import { FakeRendererFactory } from '@/features/render-engine/testing/fake-renderer'

const FILL: RenderRequest = {
  nodes: [
    {
      kind: RenderNodeKind.Pass,
      key: 'fill',
      program: RenderProgram.Fill,
      inputs: [],
      uniforms: [1, 0, 0, 1],
      width: 2,
      height: 1,
    },
  ],
  targets: ['fill'],
}

function host(...factories: FakeRendererFactory[]): {
  engine: EngineHost
  statuses: EngineStatus[]
} {
  const statuses: EngineStatus[] = []
  const engine = new EngineHost({
    factories,
    onStatus: (status) => {
      statuses.push(status)
    },
  })
  return { engine, statuses }
}

async function settle(): Promise<void> {
  for (let turn = 0; turn < 10; turn += 1) await Promise.resolve()
}

describe('the editor picks an engine (decisions 1 and 13)', () => {
  it('picks WebGPU when it starts', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const webGl2 = new FakeRendererFactory(RenderEngineKind.WebGl2)
    const { engine, statuses } = host(webGpu, webGl2)
    expect(await engine.start()).toBe(EngineStatus.WebGpu)
    expect(statuses).toEqual([EngineStatus.Starting, EngineStatus.WebGpu])
    expect(webGl2.made).toHaveLength(0)
  })

  it('picks WebGL 2 when WebGPU does not start', async () => {
    const { engine } = host(
      new FakeRendererFactory(RenderEngineKind.WebGpu, 0),
      new FakeRendererFactory(RenderEngineKind.WebGl2),
    )
    expect(await engine.start()).toBe(EngineStatus.WebGl2)
  })

  it('picks WebGL 2 when making WebGPU throws', async () => {
    const broken = new FakeRendererFactory(RenderEngineKind.WebGpu)
    broken.create = async () => {
      throw new Error('adapter failed')
    }
    const { engine } = host(
      broken,
      new FakeRendererFactory(RenderEngineKind.WebGl2),
    )
    expect(await engine.start()).toBe(EngineStatus.WebGl2)
  })

  it('falls back to the server previews when neither starts', async () => {
    const { engine, statuses } = host(
      new FakeRendererFactory(RenderEngineKind.WebGpu, 0),
      new FakeRendererFactory(RenderEngineKind.WebGl2, 0),
    )
    expect(await engine.start()).toBe(EngineStatus.Server)
    expect(statuses).toEqual([EngineStatus.Starting, EngineStatus.Server])
    await expect(engine.render(FILL)).rejects.toThrow(EngineUnavailableError)
  })

  it('starts once however often it is asked', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const { engine } = host(webGpu)
    await Promise.all([engine.start(), engine.start()])
    expect(webGpu.made).toHaveLength(1)
  })
})

describe('rendering on the picked engine', () => {
  it('renders a request and reads its picture back', async () => {
    const { engine } = host(new FakeRendererFactory(RenderEngineKind.WebGpu))
    await engine.start()
    expect((await engine.render(FILL)).get('fill')).toMatchObject({
      width: 2,
      height: 1,
    })
    const pixels = await engine.readPixels('fill')
    expect(Array.from(pixels.data)).toEqual([255, 0, 0, 255, 255, 0, 0, 255])
  })

  it('presents every target of a render together, so the canvas is read back once, and gives each frame by its key', async () => {
    const factory = new FakeRendererFactory(RenderEngineKind.WebGl2)
    const { engine } = host(factory)
    const [fill] = FILL.nodes
    if (fill?.kind !== RenderNodeKind.Pass) throw new Error('No pass.')
    const frames = await engine.render({
      nodes: [fill, { ...fill, key: 'tall', width: 1, height: 3 }],
      targets: ['fill', 'tall'],
    })
    expect(factory.made[0]?.presentCalls.map((call) => call.length)).toEqual([
      2,
    ])
    expect(frames.get('fill')).toMatchObject({ width: 2, height: 1 })
    expect(frames.get('tall')).toMatchObject({ width: 1, height: 3 })
  })

  it('says how long a render took to draw and to present, when asked', async () => {
    const { engine } = host(new FakeRendererFactory(RenderEngineKind.WebGl2))
    const timed = vi.fn()
    await engine.render(FILL, timed)
    expect(timed).toHaveBeenCalledTimes(1)
    expect(timed).toHaveBeenCalledWith({
      drawMs: expect.any(Number),
      presentMs: expect.any(Number),
    })
  })

  it('refuses to read a picture it has not rendered', async () => {
    const { engine } = host(new FakeRendererFactory(RenderEngineKind.WebGpu))
    await engine.start()
    await expect(engine.readPixels('nothing')).rejects.toThrow(
      new RenderPlanError('No picture has been rendered for "nothing".'),
    )
  })

  it('frees every texture when stopped', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const { engine, statuses } = host(webGpu)
    await engine.start()
    await engine.render(FILL)
    engine.stop()
    expect(webGpu.last.textures.size).toBe(0)
    expect(webGpu.last.destroyedRenderer).toBe(true)
    expect(statuses.at(-1)).toBe(EngineStatus.Server)
    await expect(engine.render(FILL)).rejects.toThrow(EngineUnavailableError)
  })
})

describe('a lost GPU device or context', () => {
  it('is made again on the same engine', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const { engine, statuses } = host(webGpu)
    await engine.start()
    await engine.render(FILL)
    webGpu.last.lose()
    await settle()
    expect(webGpu.made).toHaveLength(2)
    expect(statuses).toEqual([
      EngineStatus.Starting,
      EngineStatus.WebGpu,
      EngineStatus.Starting,
      EngineStatus.WebGpu,
    ])
    await expect(engine.readPixels('fill')).rejects.toThrow(RenderPlanError)
    expect((await engine.render(FILL)).get('fill')).toMatchObject({
      width: 2,
      height: 1,
    })
  })

  it('falls back to WebGL 2 when WebGPU cannot be made again', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu, 1)
    const webGl2 = new FakeRendererFactory(RenderEngineKind.WebGl2)
    const { engine, statuses } = host(webGpu, webGl2)
    await engine.start()
    webGpu.last.lose()
    await settle()
    expect(statuses.at(-1)).toBe(EngineStatus.WebGl2)
    expect(webGl2.made).toHaveLength(1)
  })

  it('falls back to the server previews when nothing can be made again', async () => {
    const webGl2 = new FakeRendererFactory(RenderEngineKind.WebGl2, 1)
    const { engine, statuses } = host(
      new FakeRendererFactory(RenderEngineKind.WebGpu, 0),
      webGl2,
    )
    await engine.start()
    webGl2.last.lose()
    await settle()
    expect(statuses.at(-1)).toBe(EngineStatus.Server)
    await expect(engine.render(FILL)).rejects.toThrow(EngineUnavailableError)
  })

  it('does not go back to an engine before the one that was lost', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu, 0)
    const webGl2 = new FakeRendererFactory(RenderEngineKind.WebGl2, 1)
    const { engine } = host(webGpu, webGl2)
    await engine.start()
    webGpu.remaining = undefined
    webGl2.last.lose()
    await settle()
    expect(webGpu.made).toHaveLength(0)
  })

  it('moves to the next engine after an engine is lost too often', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const webGl2 = new FakeRendererFactory(RenderEngineKind.WebGl2)
    const { engine, statuses } = host(webGpu, webGl2)
    await engine.start()
    for (let loss = 0; loss < ENGINE_LOSS_LIMIT; loss += 1) {
      webGpu.last.lose()
      await settle()
    }
    expect(webGpu.made).toHaveLength(ENGINE_LOSS_LIMIT)
    expect(statuses.at(-1)).toBe(EngineStatus.WebGl2)
  })

  it('fails a read that was waiting when the device was lost', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const { engine } = host(webGpu)
    await engine.start()
    await engine.render(FILL)
    const renderer = webGpu.last
    renderer.readPixels = async () => {
      renderer.lose()
      throw new Error('mapAsync failed')
    }
    await expect(engine.readPixels('fill')).rejects.toThrow(EngineLostError)
  })

  it('does not restart after it was stopped', async () => {
    const webGpu = new FakeRendererFactory(RenderEngineKind.WebGpu)
    const { engine } = host(webGpu)
    await engine.start()
    const renderer = webGpu.last
    engine.stop()
    renderer.lose()
    await settle()
    expect(webGpu.made).toHaveLength(1)
  })
})
