import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { LowLightCatalogue } from '@/features/ai/ai-tools'
import { LowLightSettingsForm } from './low-light-settings-form'

const CATALOGUE: LowLightCatalogue = {
  tool: AiToolId.LowLight,
  defaultModel: 'cidnet-generalization',
  models: [{ name: 'cidnet-generalization', description: 'HVI-CIDNet' }],
}
const SETTINGS = { model: 'cidnet-generalization', strength: 100 }

describe('LowLightSettingsForm (AI tools decisions 72, 75 and 76)', () => {
  it('shows the model and Strength the step runs with', () => {
    render(
      <LowLightSettingsForm
        catalogue={CATALOGUE}
        settings={{ ...SETTINGS, strength: 60 }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
      'HVI-CIDNet',
    )
    expect(screen.getByRole('textbox', { name: 'Strength value' })).toHaveValue(
      '60',
    )
    expect(screen.getByRole('slider', { name: 'Strength' })).toHaveAttribute(
      'aria-valuemax',
      '100',
    )
  })

  it('saves a typed Strength once it is committed, keeping the model', async () => {
    const user = userEvent.setup()
    const onChange = vi.fn()
    render(
      <LowLightSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={onChange}
      />,
    )
    const strength = screen.getByRole('textbox', { name: 'Strength value' })
    await user.clear(strength)
    await user.type(strength, '45{Enter}')
    expect(onChange).toHaveBeenLastCalledWith({
      model: 'cidnet-generalization',
      strength: 45,
    })
  })

  it('saves a slider move only when it is let go, so a drag is one change', () => {
    const onChange = vi.fn()
    render(
      <LowLightSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={onChange}
      />,
    )
    const slider = screen.getByRole('slider', { name: 'Strength' })
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith({
      model: 'cidnet-generalization',
      strength: 99,
    })
  })

  it('has no Brightness setting (AI tools decision 76)', () => {
    render(
      <LowLightSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={vi.fn()}
      />,
    )
    expect(screen.queryByRole('slider', { name: 'Brightness' })).toBeNull()
    expect(screen.getAllByRole('slider')).toHaveLength(1)
  })

  it('says so when the step names a model the server does not have', () => {
    render(
      <LowLightSettingsForm
        catalogue={CATALOGUE}
        settings={{ ...SETTINGS, model: 'gone' }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('alert')).toHaveTextContent(
      'The model "gone" is not available on the server.',
    )
  })
})
