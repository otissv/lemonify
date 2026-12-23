import { screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { LUT_GONE, createLutStep } from '@/features/luts/lut-step'
import type { LutStep } from '@/features/luts/lut-step'
import { LutStepOptions } from '@/features/luts/lut-step-options'
import {
  FILM,
  FRY,
  ICE,
  listStandardLuts,
  setLuts,
  setStandardLuts,
} from '@/test/luts-client'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/luts/luts-client', () => import('@/test/luts-client'))
vi.mock('@tanstack/react-router', () => ({
  Link: ({ to, children }: { to: string; children: React.ReactNode }) => (
    <a href={to}>{children}</a>
  ),
}))

beforeEach(() => {
  vi.resetAllMocks()
  setLuts(FILM)
  setStandardLuts(FRY, ICE)
})

function show(step: LutStep = createLutStep()) {
  const onLutChange = vi.fn()
  const onBlendChange = vi.fn()
  renderWithQuery(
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

    await waitFor(() =>
      expect(screen.getByRole('combobox', { name: 'LUT' })).toHaveTextContent(
        'Fry',
      ),
    )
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
    setLuts()
    show()

    const link = await screen.findByRole('link', {
      name: 'Import one on the LUTs page',
    })
    expect(link).toBeVisible()
    expect(link).toHaveAttribute('href', '/luts')
  })

  it('searches the collection, and leaves the search behind with it', async () => {
    const user = userEvent.setup()
    show(createLutStep('standard-fry'))
    await screen.findByText('Warm cast.')
    const box = screen.getByRole('searchbox', { name: 'Search LUTs' })

    await user.type(box, 'nothing')
    expect(await screen.findByText('No LUTs match “nothing”.')).toBeVisible()
    await user.clear(box)
    await user.type(box, 'ice')
    await waitFor(() =>
      expect(listStandardLuts).toHaveBeenLastCalledWith(
        expect.objectContaining({ category: 'color-moods', q: 'ice' }),
        expect.anything(),
      ),
    )

    await user.click(screen.getByRole('combobox', { name: 'Collection' }))
    await user.click(await screen.findByRole('option', { name: 'My LUTs' }))
    await waitFor(() => expect(box).toHaveValue(''))
  })

  it('pages a collection with more LUTs than one page holds', async () => {
    const many = Array.from({ length: 101 }, (_, index) => ({
      ...FILM,
      id: `film-${index}`,
      name: `Film ${String(index).padStart(3, '0')}`,
    }))
    setLuts(...many)
    const user = userEvent.setup()
    show()

    await user.click(await screen.findByRole('button', { name: 'Next' }))
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Next' })).toBeDisabled(),
    )
    await user.click(screen.getByRole('combobox', { name: 'LUT' }))
    expect(
      await screen.findByRole('option', { name: 'Film 100' }),
    ).toBeVisible()
  })
})
