import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  listLuts,
  listStandardCategories,
  listStandardLuts,
} from '@/features/luts/lut-functions'
import { LUT_GONE, createLutStep } from '@/features/luts/lut-step'
import type { LutStep } from '@/features/luts/lut-step'
import { LutStepOptions } from '@/features/luts/lut-step-options'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/luts/lut-functions', () => ({
  listLuts: vi.fn(),
  listStandardLuts: vi.fn(),
  listStandardCategories: vi.fn(),
  deleteLuts: vi.fn(),
}))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

const FILM = {
  id: 'film',
  category: null,
  subcategory: null,
  description: null,
  name: 'Film',
  dimension: 3 as const,
  size: 33,
  bytes: 100,
  createdAt: '2026-01-01T00:00:00.000Z',
}

const FRY = {
  ...FILM,
  id: 'standard-fry',
  name: 'Fry',
  category: 'color-moods',
  subcategory: 'warm',
  description: 'Warm cast.',
}
const ICE = { ...FRY, id: 'standard-ice', name: 'Ice', subcategory: 'cool' }
const CATEGORIES = [
  {
    id: 'color-moods',
    label: 'Colour moods',
    subcategories: [
      { id: 'warm', label: 'Warm' },
      { id: 'cool', label: 'Cool' },
    ],
  },
]

beforeEach(() => {
  resetStores()
  vi.mocked(listLuts).mockResolvedValue([FILM])
  vi.mocked(listStandardLuts).mockResolvedValue([FRY, ICE])
  vi.mocked(listStandardCategories).mockResolvedValue(CATEGORIES)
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

  it('picks a standard LUT from its category', async () => {
    const user = userEvent.setup()
    const { onLutChange } = show()

    await user.click(
      await screen.findByRole('combobox', { name: 'Collection' }),
    )
    await user.click(
      await screen.findByRole('option', { name: 'Colour moods' }),
    )
    await user.click(screen.getByRole('combobox', { name: 'LUT' }))
    await user.click(await screen.findByRole('option', { name: 'Fry' }))

    expect(onLutChange).toHaveBeenCalledWith('standard-fry', 'srgb')
  })

  it('narrows a category to a subcategory', async () => {
    const user = userEvent.setup()
    show()

    await user.click(
      await screen.findByRole('combobox', { name: 'Collection' }),
    )
    await user.click(
      await screen.findByRole('option', { name: 'Colour moods' }),
    )
    await user.click(screen.getByRole('combobox', { name: 'Subcategory' }))
    await user.click(await screen.findByRole('option', { name: 'Cool' }))
    await user.click(screen.getByRole('combobox', { name: 'LUT' }))

    expect(await screen.findByRole('option', { name: 'Ice' })).toBeVisible()
    expect(screen.queryByRole('option', { name: 'Fry' })).toBeNull()
  })

  it('says what its standard LUT does to colour', async () => {
    show(createLutStep('standard-fry'))

    expect(await screen.findByText('Warm cast.')).toBeVisible()
  })

  it('opens on the category of the standard LUT it uses', async () => {
    show(createLutStep('standard-fry'))

    expect(
      await screen.findByRole('combobox', { name: 'LUT' }),
    ).toHaveTextContent('Fry')
    expect(
      screen.getByRole('combobox', { name: 'Collection' }),
    ).toHaveTextContent('Colour moods')
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('sets the colour space the LUT expects, keeping the LUT', async () => {
    const user = userEvent.setup()
    const { onLutChange } = show(createLutStep('film'))

    await user.click(screen.getByRole('combobox', { name: 'Input' }))
    await user.click(screen.getByRole('option', { name: 'Linear' }))

    expect(onLutChange).toHaveBeenCalledWith('film', 'linear')
  })

  it('sets its opacity in the blend section, as every step does', async () => {
    const user = userEvent.setup()
    const { onBlendChange } = show(createLutStep('film'))

    await user.click(screen.getByRole('slider', { name: 'Opacity' }))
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

  it('points to the LUTs page when there is no LUT to pick', async () => {
    vi.mocked(listLuts).mockResolvedValue([])
    show()

    const link = await screen.findByRole('link', {
      name: 'Import one on the LUTs page',
    })
    expect(link).toBeVisible()
    expect(link).toHaveAttribute('href', '/luts')
  })
})
