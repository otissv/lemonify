import { describe, expect, it } from 'vitest'

import { AiStandInKind, aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'

describe('the stand-in of each AI tool (decisions 7 and 8 of the browser preview to-do)', () => {
  it('stands in for upscale with a resize to the upscaled size', () => {
    expect(
      aiStandIn({
        tool: AiToolId.Upscale,
        settings: { model: 'm', scale: 3, iterations: 1, tta: false },
      }),
    ).toEqual({ kind: AiStandInKind.Scale, factor: 3 })
  })

  it('passes the picture on unchanged for Colourise, which keeps the size (AI tools decision 62)', () => {
    expect(
      aiStandIn({
        tool: AiToolId.Colourise,
        settings: { model: 'ddcolor-large', strength: 50 },
      }),
    ).toEqual({ kind: AiStandInKind.PassThrough })
  })

  it('passes the picture on unchanged for Deblur, which keeps the size (AI tools decision 68)', () => {
    expect(
      aiStandIn({
        tool: AiToolId.Deblur,
        settings: { blur: DeblurBlur.Motion, strength: 50 },
      }),
    ).toEqual({ kind: AiStandInKind.PassThrough })
  })

  it('passes the picture on unchanged for Low-light enhance, which keeps the size (AI tools decision 73)', () => {
    expect(
      aiStandIn({
        tool: AiToolId.LowLight,
        settings: { model: 'cidnet-generalization', strength: 50 },
      }),
    ).toEqual({ kind: AiStandInKind.PassThrough })
  })

  it("keeps the size for Smart crop's matte, which is the size of the picture it was worked out from (AI tools decision 59)", () => {
    expect(
      aiStandIn({ tool: AiToolId.Saliency, settings: { model: 'u2net' } }),
    ).toEqual({ kind: AiStandInKind.PassThrough })
  })
})
