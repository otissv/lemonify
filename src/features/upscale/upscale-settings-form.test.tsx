import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { UpscaleSettingsForm } from '@/features/upscale/upscale-settings-form'
import type { UpscaleCatalogue } from '@/features/upscale/upscale-settings'

const CATALOGUE: UpscaleCatalogue = {
  defaultModel: 'nomos',
  models: [
    {
      name: 'nomos',
      category: 'upscale',
      description: 'Nomos 8k SC',
      scales: [4],
      noise: null,
    },
  ],
}

describe('UpscaleSettingsForm', () => {
  it('shows no licence, which only the Credits dialog names (AI tools decision 8)', () => {
    render(
      <UpscaleSettingsForm
        catalogue={CATALOGUE}
        settings={{ model: 'nomos', scale: 4, iterations: 1, tta: false }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.queryByText(/CC BY|licen/i)).toBeNull()
    expect(screen.queryByRole('link')).toBeNull()
  })
})
