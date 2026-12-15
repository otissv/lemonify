import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'

import { FakeAiEngine } from '../testing/fakes.ts'
import type { AiEngine } from './ai-engine.ts'
import {
  AiToolRegistry,
  generativeFillEntry,
  objectRemovalEntry,
  upscaleEntry,
} from './ai-tool-registry.ts'

const SETTINGS = { model: 'm', scale: 4, iterations: 1, tta: false }

describe('AiToolRegistry', () => {
  const registry = new AiToolRegistry([upscaleEntry(new FakeAiEngine())])

  it('lists the tools it knows', () => {
    expect(registry.list().map(({ id }) => id)).toEqual([AiToolId.Upscale])
  })

  it('gives the models a tool offers and which one a new step starts with', async () => {
    const engine = new FakeAiEngine()
    engine.catalogueOf = {
      tool: AiToolId.Upscale,
      defaultModel: 'fake',
      models: [],
    }
    const withEngine = new AiToolRegistry([upscaleEntry(engine)])
    await expect(withEngine.catalogue(AiToolId.Upscale)).resolves.toEqual({
      tool: AiToolId.Upscale,
      defaultModel: 'fake',
      models: [],
    })
  })

  it('refuses the catalogue of a tool it does not have', async () => {
    const empty = new AiToolRegistry([])
    await expect(empty.catalogue(AiToolId.Upscale)).rejects.toThrow(
      /not available/,
    )
  })

  it('refuses a tool it does not have', () => {
    const empty = new AiToolRegistry([])
    expect(() => empty.get(AiToolId.Upscale)).toThrow(/not available/)
  })

  it('batches images with equal settings, however the keys were written', () => {
    const { batchKey } = registry.get(AiToolId.Upscale)
    const reordered = {
      tta: false,
      iterations: 1,
      scale: 4,
      model: 'm',
    }
    expect(batchKey(SETTINGS)).toBe(batchKey(reordered))
    expect(batchKey({ ...SETTINGS, scale: 2 })).not.toBe(batchKey(SETTINGS))
    expect(batchKey({ ...SETTINGS, model: 'other' })).not.toBe(
      batchKey(SETTINGS),
    )
  })

  it('keys an Object removal batch by a short fingerprint of its area, so no picture is held in the key', () => {
    const removal = new AiToolRegistry([objectRemovalEntry(new FakeAiEngine())])
    const { batchKey } = removal.get(AiToolId.ObjectRemoval)
    const area = { left: 1, top: 2, width: 3, height: 4, png: 'A'.repeat(4000) }
    const key = batchKey({ model: 'lama', area })
    expect(key).toMatch(/^object-removal:[0-9a-f]{64}$/)
    expect(batchKey({ area, model: 'lama' })).toBe(key)
    expect(batchKey({ model: 'lama', area: { ...area, left: 2 } })).not.toBe(
      key,
    )
  })

  it("frees every other engine's graphics memory for a tool that holds the GPU alone, as generative fill does (decision 101)", async () => {
    const freed: string[] = []
    const engineNamed = (name: string): AiEngine => ({
      run: () => ({ result: Promise.resolve([]), cancel() {} }),
      async releaseGpu() {
        freed.push(name)
      },
    })
    const inpaint = engineNamed('inpaint')
    const fill = engineNamed('fill')
    const withFill = new AiToolRegistry([
      objectRemovalEntry(inpaint),
      generativeFillEntry(fill),
      upscaleEntry(new FakeAiEngine()),
    ])
    expect(withFill.get(AiToolId.GenerativeFill).holdsGpuAlone).toBe(true)
    expect(withFill.get(AiToolId.ObjectRemoval).holdsGpuAlone).toBeUndefined()
    await withFill.releaseGpuExcept(AiToolId.GenerativeFill)
    expect(freed).toEqual(['inpaint'])
  })

  it('keys a generative fill batch by a fingerprint of its settings, so each fill is its own batch', () => {
    const { batchKey } = new AiToolRegistry([
      generativeFillEntry(new FakeAiEngine()),
    ]).get(AiToolId.GenerativeFill)
    const settings = {
      model: 'kandinsky-2-2',
      area: { left: 0, top: 0, width: 1, height: 1, png: 'x'.repeat(5000) },
      prompt: 'a bench',
      seed: 1,
    }
    expect(batchKey(settings)).toMatch(/^generative-fill:[0-9a-f]{64}$/)
    expect(batchKey({ ...settings, seed: 2 })).not.toBe(batchKey(settings))
  })
})
