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
      credit: {
        text: 'Nomos 8k SC by Helaman, licensed under CC BY 4.0',
        licence: 'CC BY 4.0',
        licenceUrl: 'https://creativecommons.org/licenses/by/4.0/',
        author: 'Helaman',
        source: 'https://openmodeldb.info/models/4x-Nomos8kSC',
      },
    },
  ],
}

describe('UpscaleSettingsForm', () => {
  it('credits the chosen model with its author, licence and source', () => {
    render(
      <UpscaleSettingsForm
        catalogue={CATALOGUE}
        settings={{ model: 'nomos', scale: 4, iterations: 1, tta: false }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByText(/By Helaman/)).toBeInTheDocument()
    expect(screen.getByRole('link', { name: 'CC BY 4.0' })).toHaveAttribute(
      'href',
      'https://creativecommons.org/licenses/by/4.0/',
    )
    expect(
      screen.getByRole('link', { name: 'Source of Nomos 8k SC' }),
    ).toHaveAttribute('href', 'https://openmodeldb.info/models/4x-Nomos8kSC')
  })
})
