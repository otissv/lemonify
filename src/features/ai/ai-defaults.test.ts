import { describe, expect, it } from 'vitest'

import { aiStepSummary, startingAiContent } from '@/features/ai/ai-defaults'
import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import type { AiCatalogue } from '@/features/ai/ai-tools'
import { createAiStep } from '@/features/pipeline/pipeline'

const COLOURISE: AiCatalogue = {
  tool: AiToolId.Colourise,
  defaultModel: 'ddcolor-large',
  models: [{ name: 'ddcolor-large', description: 'DDColor large' }],
}

describe('the settings a new Colourise step starts with (AI tools decisions 60 and 64)', () => {
  it("starts with its catalogue's model at full Strength", () => {
    expect(startingAiContent(AiToolId.Colourise, COLOURISE)).toEqual({
      tool: AiToolId.Colourise,
      settings: { model: 'ddcolor-large', strength: 100 },
    })
  })

  it("refuses another tool's catalogue", () => {
    expect(() => startingAiContent(AiToolId.Denoise, COLOURISE)).toThrow(
      RangeError,
    )
  })

  it('sums the step up by its model and Strength', () => {
    expect(
      aiStepSummary(
        createAiStep({
          tool: AiToolId.Colourise,
          settings: { model: 'ddcolor-large', strength: 40 },
        }),
      ),
    ).toBe('ddcolor-large · 40%')
  })
})

const DEBLUR: AiCatalogue = {
  tool: AiToolId.Deblur,
  defaultBlur: DeblurBlur.Motion,
  models: [
    {
      name: 'restormer-motion',
      description: 'Restormer motion',
      blur: DeblurBlur.Motion,
    },
    {
      name: 'restormer-defocus',
      description: 'Restormer defocus',
      blur: DeblurBlur.Focus,
    },
  ],
}

describe('the settings a new Deblur step starts with (AI tools decisions 66 and 70)', () => {
  it("starts with its catalogue's blur at full Strength", () => {
    expect(startingAiContent(AiToolId.Deblur, DEBLUR)).toEqual({
      tool: AiToolId.Deblur,
      settings: { blur: DeblurBlur.Motion, strength: 100 },
    })
  })

  it('sums the step up by its blur and Strength', () => {
    expect(
      aiStepSummary(
        createAiStep({
          tool: AiToolId.Deblur,
          settings: { blur: DeblurBlur.Focus, strength: 60 },
        }),
      ),
    ).toBe('Focus blur · 60%')
  })
})

const LOW_LIGHT: AiCatalogue = {
  tool: AiToolId.LowLight,
  defaultModel: 'cidnet-generalization',
  models: [{ name: 'cidnet-generalization', description: 'HVI-CIDNet' }],
}

describe('the settings a new Low-light enhance step starts with (AI tools decisions 72, 75 and 76)', () => {
  it("starts with its catalogue's model at full Strength", () => {
    expect(startingAiContent(AiToolId.LowLight, LOW_LIGHT)).toEqual({
      tool: AiToolId.LowLight,
      settings: { model: 'cidnet-generalization', strength: 100 },
    })
  })

  it('sums the step up by its model and Strength', () => {
    expect(
      aiStepSummary(
        createAiStep({
          tool: AiToolId.LowLight,
          settings: { model: 'cidnet-generalization', strength: 40 },
        }),
      ),
    ).toBe('cidnet-generalization · 40%')
  })
})
