import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import { MaskTintControl } from '@/features/masks/mask-tint-control'
import { DEFAULT_MASK_TINT } from '@/features/masks/mask-tint'
import { resetStores } from '@/store/reset-stores'
import { PREFERENCES_STORAGE_KEY, useUiStore } from '@/store/ui-store'

async function openPicker() {
  const user = userEvent.setup()
  render(<MaskTintControl />)
  await user.click(screen.getByRole('button', { name: 'Mask tint picker' }))
  return user
}

describe("the mask tint's colour and opacity (masks decision 25)", () => {
  beforeEach(() => {
    localStorage.clear()
    resetStores()
  })

  it('starts as a half see-through red', () => {
    expect(useUiStore.getState().maskTint).toEqual(DEFAULT_MASK_TINT)
  })

  it('reads a typed hex as the colour and its opacity, as every colour field does', async () => {
    const user = await openPicker()
    const hex = screen.getByRole('textbox', { name: 'Hex' })

    await user.clear(hex)
    await user.type(hex, '00ff0080{Enter}')

    expect(useUiStore.getState().maskTint).toEqual({
      colour: '#00ff00',
      opacity: 50,
    })
  })

  it('changes the opacity, keeping the colour', async () => {
    const user = await openPicker()
    const opacity = screen.getByRole('spinbutton', { name: 'Opacity' })

    await user.clear(opacity)
    await user.type(opacity, '80{Enter}')

    expect(useUiStore.getState().maskTint).toEqual({
      colour: '#ff0000',
      opacity: 80,
    })
  })

  it('is kept in this browser, and a stored value that is not valid is the default', async () => {
    await useUiStore.persist.rehydrate()
    useUiStore.getState().setMaskTint({ colour: '#123456', opacity: 30 })
    const kept = localStorage.getItem(PREFERENCES_STORAGE_KEY) ?? ''
    resetStores()
    localStorage.setItem(PREFERENCES_STORAGE_KEY, kept)
    await useUiStore.persist.rehydrate()
    expect(useUiStore.getState().maskTint).toEqual({
      colour: '#123456',
      opacity: 30,
    })

    localStorage.setItem(
      PREFERENCES_STORAGE_KEY,
      JSON.stringify({ state: { maskTint: { colour: 'red' } }, version: 0 }),
    )
    await useUiStore.persist.rehydrate()
    expect(useUiStore.getState().maskTint).toEqual(DEFAULT_MASK_TINT)
  })
})
