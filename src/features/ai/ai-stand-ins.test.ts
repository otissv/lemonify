import { describe, expect, it } from 'vitest'

import { AiStandInKind, aiStandIn } from '@/features/ai/ai-stand-ins'
import { AiToolId } from '@/features/ai/ai-tools'

describe('the stand-in of each AI tool (decisions 7 and 8 of the browser preview to-do)', () => {
  it('stands in for upscale with a resize to the upscaled size', () => {
    expect(
      aiStandIn({
        tool: AiToolId.Upscale,
        settings: { model: 'm', scale: 3, iterations: 1, tta: false },
      }),
    ).toEqual({ kind: AiStandInKind.Scale, factor: 3 })
  })
})
