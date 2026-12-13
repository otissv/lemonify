import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { AiToolId, DeblurBlur } from '@/features/ai/ai-tools'
import type { DeblurCatalogue, DeblurSettings } from '@/features/ai/ai-tools'
import { DeblurSettingsForm } from './deblur-settings-form'

const CATALOGUE: DeblurCatalogue = {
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
const SETTINGS: DeblurSettings = { blur: DeblurBlur.Motion, strength: 100 }

describe('DeblurSettingsForm (AI tools decisions 66 and 70)', () => {
  it('shows the blur and Strength the step runs with', () => {
    render(
      <DeblurSettingsForm
        catalogue={CATALOGUE}
        settings={{ blur: DeblurBlur.Focus, strength: 60 }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('combobox', { name: 'Blur' })).toHaveTextContent(
      'Focus',
    )
    expect(screen.getByRole('textbox', { name: 'Strength value' })).toHaveValue(
      '60',
    )
  })

  it('offers each kind of blur the server has a model for, and saves the one picked, keeping Strength', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DeblurSettingsForm
        catalogue={CATALOGUE}
        settings={{ ...SETTINGS, strength: 70 }}
        onChange={onChange}
      />,
    )
    await user.click(screen.getByRole('combobox', { name: 'Blur' }))
    expect(
      screen.getAllByRole('option').map((option) => option.textContent),
    ).toEqual(['Motion', 'Focus'])
    await user.click(screen.getByRole('option', { name: 'Focus' }))
    expect(onChange).toHaveBeenLastCalledWith({
      blur: DeblurBlur.Focus,
      strength: 70,
    })
  })

  it('saves a typed Strength once it is committed, keeping the blur', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <DeblurSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={onChange}
      />,
    )
    const strength = screen.getByRole('textbox', { name: 'Strength value' })
    await user.clear(strength)
    await user.type(strength, '45{Enter}')
    expect(onChange).toHaveBeenLastCalledWith({
      blur: DeblurBlur.Motion,
      strength: 45,
    })
  })

  it('saves a slider move only when it is let go, so a drag is one change', () => {
    const onChange = vi.fn()
    render(
      <DeblurSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={onChange}
      />,
    )
    fireEvent.keyDown(screen.getByRole('slider', { name: 'Strength' }), {
      key: 'ArrowLeft',
    })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith({
      blur: DeblurBlur.Motion,
      strength: 99,
    })
  })

  it('says so when the server has no model for the blur the step names', () => {
    render(
      <DeblurSettingsForm
        catalogue={{ ...CATALOGUE, models: CATALOGUE.models.slice(0, 1) }}
        settings={{ blur: DeblurBlur.Focus, strength: 100 }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The server has no model for focus blur.',
    )
  })
})
