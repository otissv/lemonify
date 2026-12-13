import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import type { FaceRestoreCatalogue } from '@/features/ai/ai-tools'
import { FaceRestoreSettingsForm } from './face-restore-settings-form'

const CATALOGUE: FaceRestoreCatalogue = {
  tool: AiToolId.FaceRestore,
  defaultModel: 'restoreformer-pp',
  models: [{ name: 'restoreformer-pp', description: 'RestoreFormer++' }],
}
const SETTINGS = { model: 'restoreformer-pp', strength: 100 }

describe('FaceRestoreSettingsForm (AI tools decisions 41 and 45)', () => {
  it('shows the model and Strength the step runs with', () => {
    render(
      <FaceRestoreSettingsForm
        catalogue={CATALOGUE}
        settings={{ ...SETTINGS, strength: 60 }}
        onChange={vi.fn()}
      />,
    )
    expect(screen.getByRole('combobox', { name: 'Model' })).toHaveTextContent(
      'RestoreFormer++',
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
      <FaceRestoreSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={onChange}
      />,
    )
    const strength = screen.getByRole('textbox', { name: 'Strength value' })
    await user.clear(strength)
    await user.type(strength, '45{Enter}')
    expect(onChange).toHaveBeenLastCalledWith({
      model: 'restoreformer-pp',
      strength: 45,
    })
  })

  it('saves a slider move only when it is let go, so a drag is one change', () => {
    const onChange = vi.fn()
    render(
      <FaceRestoreSettingsForm
        catalogue={CATALOGUE}
        settings={SETTINGS}
        onChange={onChange}
      />,
    )
    const slider = screen.getByRole('slider', { name: 'Strength' })
    fireEvent.keyDown(slider, { key: 'ArrowLeft' })
    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenLastCalledWith({
      model: 'restoreformer-pp',
      strength: 99,
    })
  })

  it('says so when the step names a model the server does not have', () => {
    render(
      <FaceRestoreSettingsForm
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
