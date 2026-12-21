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

  it('takes Face restoration with a model and a Strength from 0 to 100 (AI tools decision 45)', () => {
    expect(
      schema.parse({
        tool: 'face-restore',
        settings: { model: 'restoreformer-pp', strength: 60 },
      }),
    ).toEqual({
      tool: AiToolId.FaceRestore,
      settings: { model: 'restoreformer-pp', strength: 60 },
    })
  })

  it('refuses a Face restoration Strength outside 0 to 100, a fraction or none', () => {
    for (const strength of [-1, 101, 50.5, undefined])
      expect(
        schema.safeParse({
          tool: 'face-restore',
          settings: { model: 'restoreformer-pp', strength },
        }).success,
      ).toBe(false)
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
