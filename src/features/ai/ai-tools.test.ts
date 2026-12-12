import { describe, expect, it } from 'vitest'

import { AiToolId, aiToolSchema } from '@/features/ai/ai-tools'

describe('the settings of an AI step, as the website and the CLI give them', () => {
  const schema = aiToolSchema({})

  it('takes Denoise with only a model (AI tools decision 39)', () => {
    expect(
      schema.parse({
        tool: 'denoise',
        settings: { model: 'scunet-real-psnr' },
      }),
    ).toEqual({
      tool: AiToolId.Denoise,
      settings: { model: 'scunet-real-psnr' },
    })
  })

  it("refuses Denoise with another tool's settings or none", () => {
    expect(
      schema.safeParse({
        tool: 'denoise',
        settings: { model: 'm', scale: 2 },
      }).success,
    ).toBe(false)
    expect(
      schema.safeParse({ tool: 'denoise', settings: { model: '' } }).success,
    ).toBe(false)
  })
})
