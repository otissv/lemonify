import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { DenoiseCatalogue } from '@/features/ai/ai-tools'
import { DenoiseSettingsForm } from './denoise-settings-form'

const CATALOGUE: DenoiseCatalogue = {
  tool: AiToolId.Denoise,
  defaultModel: 'scunet-real-psnr',
  models: [{ name: 'scunet-real-psnr', description: 'SCUNet' }],
}

describe('DenoiseSettingsForm (AI tools decision 39)', () => {
  it('offers only the model, showing the one the step runs', () => {
    render(
      <DenoiseSettingsForm
        catalogue={CATALOGUE}
        settings={{ model: 'scunet-real-psnr' }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
      'SCUNet',
    )
    expect(screen.queryByRole('slider')).toBeNull()
  })

  it('says so when the step names a model the server does not have', () => {
    render(
      <DenoiseSettingsForm
        catalogue={CATALOGUE}
        settings={{ model: 'gone' }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The model "gone" is not available on the server.',
    )
  })
})
