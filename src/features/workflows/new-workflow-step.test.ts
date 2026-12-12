import { describe, expect, it } from 'vitest'
import { NO_PORTRAIT_FOCUS_IN_WORKFLOWS } from '@/features/pipeline/input-layer-rules'

import { REVEAL_ALL } from '@/features/masks/mask'
import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { AiToolId } from '@/features/ai/ai-tools'
import { PIXEL_LAYER_KIND } from '@/features/pipeline/layer-kinds'
import { newWorkflowStep } from '@/features/workflows/new-workflow-step'
import { NO_CATALOGUE } from '@/features/tools/add-tool'

const CATALOGUES: AiCatalogues = [
  {
    tool: AiToolId.Upscale,
    catalogue: {
      tool: AiToolId.Upscale,
      defaultModel: 'siax',
      models: [
        {
          name: 'siax',
          category: 'upscale',
          description: 'NMKD Siax',
          scales: [2, 4],
          noise: null,
        },
      ],
    },
  },
  {
    tool: AiToolId.Denoise,
    catalogue: {
      tool: AiToolId.Denoise,
      defaultModel: 'scunet-real-psnr',
      models: [{ name: 'scunet-real-psnr', description: 'SCUNet' }],
    },
  },
  {
    tool: AiToolId.FaceRestore,
    catalogue: {
      tool: AiToolId.FaceRestore,
      defaultModel: 'restoreformer-pp',
      models: [{ name: 'restoreformer-pp', description: 'RestoreFormer++' }],
    },
  },
]

describe('newWorkflowStep', () => {
  it('refuses Portrait focus, which is not offered in workflows (AI tools decision 29)', () => {
    expect(
      newWorkflowStep({ kind: 'portrait-focus', value: 'portrait-focus' }, []),
    ).toEqual({ problem: NO_PORTRAIT_FOCUS_IN_WORKFLOWS })
  })

  it('makes a mask layer that shows everything', () => {
    expect(newWorkflowStep({ kind: 'mask-layer' }, [])).toMatchObject({
      step: { kind: 'mask-layer', enabled: true, mask: REVEAL_ALL },
    })
  })

  it('makes a gradient layer and a colour layer as a document starts them (fill layers to-do)', () => {
    expect(newWorkflowStep({ kind: 'gradient-layer' }, [])).toMatchObject({
      step: {
        kind: 'gradient-layer',
        enabled: true,
        fill: { type: 'linear', from: [0, 50], to: [100, 50] },
      },
    })
    expect(newWorkflowStep({ kind: 'colour-layer' }, [])).toMatchObject({
      step: {
        kind: 'colour-layer',
        enabled: true,
        fill: { colour: '#000000' },
      },
    })
  })

  it('makes an empty pixel layer, a group and a Sharp step', () => {
    expect(newWorkflowStep({ kind: 'pixel-layer' }, [])).toMatchObject({
      step: { kind: PIXEL_LAYER_KIND, enabled: true },
    })
    expect(newWorkflowStep({ kind: 'group' }, [])).toMatchObject({
      step: { kind: 'group', steps: [] },
    })
    expect(newWorkflowStep({ kind: 'sharp', value: 'blur' }, [])).toMatchObject(
      { step: { kind: 'sharp', op: 'blur' } },
    )
  })

  it('starts a Sharp step with the values the website fills in', () => {
    expect(
      newWorkflowStep({ kind: 'sharp', value: 'scale' }, []),
    ).toMatchObject({ step: { op: 'scale', options: { percent: 100 } } })
  })

  it('makes an AI step with the settings its catalogue starts from', () => {
    expect(
      newWorkflowStep({ kind: 'ai', value: AiToolId.Upscale }, CATALOGUES),
    ).toMatchObject({
      step: { kind: 'ai', tool: AiToolId.Upscale, settings: { model: 'siax' } },
    })
  })

  it("makes a Denoise step with its catalogue's model, its only setting (AI tools decision 39)", () => {
    expect(
      newWorkflowStep({ kind: 'ai', value: AiToolId.Denoise }, CATALOGUES),
    ).toMatchObject({
      step: {
        kind: 'ai',
        tool: AiToolId.Denoise,
        settings: { model: 'scunet-real-psnr' },
      },
    })
  })

  it("makes a Face restoration step with its catalogue's model at full Strength (AI tools decision 45)", () => {
    expect(
      newWorkflowStep({ kind: 'ai', value: AiToolId.FaceRestore }, CATALOGUES),
    ).toMatchObject({
      step: {
        kind: 'ai',
        tool: AiToolId.FaceRestore,
        settings: { model: 'restoreformer-pp', strength: 100 },
      },
    })
  })

  it('says when the server does not offer the AI tool', () => {
    expect(
      newWorkflowStep({ kind: 'ai', value: AiToolId.Upscale }, []),
    ).toEqual({ problem: NO_CATALOGUE })
  })
})
