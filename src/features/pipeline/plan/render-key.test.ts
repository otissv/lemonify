import { describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { createAiStep, createSharpStep } from '@/features/pipeline/pipeline'

import { renderKey } from '@/features/pipeline/plan/render-key'

const HASH = 'a'.repeat(64)
const UPSCALE = {
  tool: AiToolId.Upscale,
  settings: { model: 'm', scale: 4, iterations: 1, tta: false },
} as const

describe('renderKey', async () => {
  it('is the same for the same Source and steps', async () => {
    const step = createSharpStep('blur', { sigma: 3 })
    expect(await renderKey(HASH, [step])).toBe(await renderKey(HASH, [step]))
    expect(await renderKey(HASH, [step])).toMatch(/^[0-9a-f]{64}$/)
  })

  it('ignores step ids, option order and whether a step is on', async () => {
    const a = createSharpStep('resize', { width: 10, height: 20 })
    const b = {
      ...createSharpStep('resize', { height: 20, width: 10 }),
      enabled: false,
    }
    expect(await renderKey(HASH, [a])).toBe(await renderKey(HASH, [b]))
  })

  it('changes with a step’s blend, and a step without one keeps the key it always had', async () => {
    const blur = createSharpStep('blur', { sigma: 3 })
    const blended = {
      ...blur,
      blend: { mode: 'multiply' as const, opacity: 50 },
    }
    const fainter = {
      ...blur,
      blend: { mode: 'multiply' as const, opacity: 40 },
    }

    expect(await renderKey(HASH, [blended])).not.toBe(
      await renderKey(HASH, [blur]),
    )
    expect(await renderKey(HASH, [blended])).not.toBe(
      await renderKey(HASH, [fainter]),
    )
    expect(await renderKey(HASH, [{ ...blur, blend: undefined }])).toBe(
      await renderKey(HASH, [blur]),
    )
  })

  it('changes with the Source, the options, the order and the steps', async () => {
    const blur = createSharpStep('blur', { sigma: 3 })
    const sharper = createSharpStep('blur', { sigma: 4 })
    const flip = createSharpStep('flip')
    const keys = new Set([
      await renderKey(HASH, [blur]),
      await renderKey('b'.repeat(64), [blur]),
      await renderKey(HASH, [sharper]),
      await renderKey(HASH, [blur, flip]),
      await renderKey(HASH, [flip, blur]),
      await renderKey(HASH, []),
    ])
    expect(keys.size).toBe(6)
  })

  it('tells AI tools and their settings apart', async () => {
    const base = createAiStep(UPSCALE)
    const bigger = createAiStep({
      tool: AiToolId.Upscale,
      settings: { ...UPSCALE.settings, scale: 2 },
    })
    expect(await renderKey(HASH, [base])).not.toBe(
      await renderKey(HASH, [bigger]),
    )
  })
})
