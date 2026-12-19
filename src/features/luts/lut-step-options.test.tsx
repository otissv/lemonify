import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { listLuts } from '@/features/luts/lut-functions'
import { LUT_GONE, createLutStep } from '@/features/luts/lut-step'
import type { LutStep } from '@/features/luts/lut-step'
import { LutStepOptions } from '@/features/luts/lut-step-options'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/luts/lut-functions', () => ({
  listLuts: vi.fn(),
  deleteLuts: vi.fn(),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ children }: { children: React.ReactNode }) => (
    <a href="/library">{children}</a>
  ),
}))

const FILM = {
  id: 'film',
  name: 'Film',
  dimension: 3 as const,
  size: 33,
  bytes: 100,
  createdAt: '2026-01-01T00:00:00.000Z',
}

beforeEach(() => {
  resetStores()
  vi.mocked(listLuts).mockResolvedValue([FILM])
})

function show(step: LutStep = createLutStep()) {
  const onLutChange = vi.fn()
  const onBlendChange = vi.fn()
  render(
    <LutStepOptions
      step={step}
      onLutChange={onLutChange}
      onBlendChange={onBlendChange}
    />,
  )
  return { onLutChange, onBlendChange }
}

describe('LutStepOptions', () => {
  it('picks a LUT from the library, keeping the input', async () => {
    const user = userEvent.setup()
    const { onLutChange } = show({ ...createLutStep(), input: 'linear' })

    await user.click(await screen.findByRole('combobox', { name: 'LUT' }))
    await user.click(await screen.findByRole('option', { name: 'Film' }))

    expect(onLutChange).toHaveBeenCalledWith('film', 'linear')
  })

  it('sets the colour space the LUT expects, keeping the LUT', async () => {
    const user = userEvent.setup()
    const { onLutChange } = show(createLutStep('film'))

    await user.click(screen.getByRole('combobox', { name: 'Input' }))
    await user.click(screen.getByRole('option', { name: 'Linear' }))

    expect(onLutChange).toHaveBeenCalledWith('film', 'linear')
  })

  it('sets the strength as the opacity of its blend', async () => {
    const user = userEvent.setup()
    const { onBlendChange } = show(createLutStep('film'))

    await user.click(screen.getByRole('slider', { name: 'Strength' }))
    await user.keyboard('{ArrowLeft}')
    await user.tab()
    await user.tab()
    await user.tab()

    expect(onBlendChange).toHaveBeenCalledWith({ mode: 'normal', opacity: 99 })
  })

  it('says when its LUT is no longer in the library', async () => {
    show(createLutStep('deleted'))

    expect(await screen.findByRole('status')).toHaveTextContent(LUT_GONE)
  })

  it('points to the Library page when there is no LUT to pick', async () => {
    vi.mocked(listLuts).mockResolvedValue([])
    show()

    expect(
      await screen.findByRole('link', { name: 'Import one in the library' }),
    ).toBeVisible()
  })
})
