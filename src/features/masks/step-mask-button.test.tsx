import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { HIDE_ALL, asStepMask } from '@/features/masks/mask'
import { StepMaskButton } from '@/features/masks/step-mask-button'
import { transparencyMask } from '@/features/masks/transparency-mask-functions'
import { maskFromSelection } from '@/features/painting/painting-actions'
import { setOwnMask } from '@/features/pipeline/pipeline-actions'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'

vi.mock('@/features/masks/transparency-mask-functions', () => ({
  transparencyMask: vi.fn(),
}))
vi.mock('@/features/painting/painting-actions', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  maskFromSelection: vi.fn(),
}))
vi.mock('@/features/pipeline/pipeline-actions', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  setOwnMask: vi.fn(),
}))

const MADE = { density: 100, steps: [], enabled: true, pinned: false }
const NAME = 'Edit the mask of Photo'

interface Shown {
  masked?: boolean
  pixelLayer?: boolean
  hasPicture?: boolean
  selected?: boolean
}

function show({
  masked = false,
  pixelLayer = true,
  hasPicture = true,
  selected = true,
}: Shown = {}) {
  render(
    <StepMaskButton
      documentId="doc"
      stepId="step"
      label="Photo"
      masked={masked}
      pixelLayer={pixelLayer}
      hasPicture={hasPicture}
      selected={selected}
    />,
  )
  return userEvent.setup()
}

async function openMenu(user: ReturnType<typeof userEvent.setup>) {
  screen.getByRole('button', { name: NAME }).focus()
  await user.keyboard('{ArrowDown}')
}

function item(name: string): HTMLElement {
  return screen.getByRole('menuitemradio', { name })
}

beforeEach(() => {
  resetStores()
  vi.mocked(transparencyMask).mockReset()
  vi.mocked(maskFromSelection).mockReset()
  vi.mocked(setOwnMask).mockReset()
})

describe("a step's mask button (masks decision 26)", () => {
  it('shows the mask options, and a second click goes back to the step', async () => {
    const user = show()
    const button = screen.getByRole('button', { name: NAME })

    await user.click(button)

    expect(useUiStore.getState().maskPicked.doc).toBe(true)
    expect(useUiStore.getState().activeTool).toBe('options')
    expect(button).toHaveAttribute('aria-pressed', 'true')
    await user.click(button)
    expect(useUiStore.getState().maskPicked.doc).toBe(false)
  })

  it('lists the five ways of starting a mask on a pixel layer, and two elsewhere', async () => {
    const user = show()
    await openMenu(user)
    expect(
      screen.getAllByRole('menuitemradio').map((each) => each.textContent),
    ).toEqual([
      'Add mask',
      'Add hiding mask',
      'Reveal selection',
      'Hide selection',
      'From transparency',
      'Delete mask',
    ])
  })

  it('deletes the mask as one change, and is greyed out with no mask', async () => {
    const user = show({ masked: true })
    await openMenu(user)
    await user.click(item('Delete mask'))

    expect(setOwnMask).toHaveBeenCalledWith('doc', 'step', null)
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('greys out Delete mask on a step with no mask', async () => {
    const user = show()
    await openMenu(user)
    expect(item('Delete mask')).toHaveAttribute('aria-disabled', 'true')
  })

  it('offers only Add mask and Add hiding mask on a step that is not a pixel layer', async () => {
    const user = show({ pixelLayer: false })
    await openMenu(user)
    expect(
      screen.getAllByRole('menuitemradio').map((each) => each.textContent),
    ).toEqual(['Add mask', 'Add hiding mask', 'Delete mask'])
  })

  it('greys out what cannot be used now', async () => {
    const user = show({ selected: false, hasPicture: false })
    await openMenu(user)
    for (const name of [
      'Reveal selection',
      'Hide selection',
      'From transparency',
    ])
      expect(item(name)).toHaveAttribute('aria-disabled', 'true')
  })

  it('adds a mask at once on a step with none, and edits it', async () => {
    const user = show()
    await openMenu(user)
    await user.click(item('Add hiding mask'))

    expect(setOwnMask).toHaveBeenCalledWith('doc', 'step', asStepMask(HIDE_ALL))
    expect(screen.queryByRole('alertdialog')).toBeNull()
    expect(useUiStore.getState().maskPicked.doc).toBe(true)
  })

  it('asks before replacing a mask, and changes nothing when cancelled', async () => {
    const user = show({ masked: true })
    await openMenu(user)
    await user.click(item('Add mask'))

    const dialog = screen.getByRole('alertdialog')
    expect(dialog).toHaveTextContent(
      'Adding a mask will delete the current mask.',
    )
    await user.click(screen.getByRole('button', { name: 'Cancel' }))
    expect(setOwnMask).not.toHaveBeenCalled()
  })

  it('replaces the mask once confirmed', async () => {
    const user = show({ masked: true })
    await openMenu(user)
    await user.click(item('Reveal selection'))
    await user.click(screen.getByRole('button', { name: 'Replace' }))

    expect(maskFromSelection).toHaveBeenCalledWith('doc', 'step', false)
  })

  it('makes a mask from transparency through the core, and says why when it cannot', async () => {
    vi.mocked(transparencyMask).mockResolvedValueOnce(MADE)
    const user = show()
    await openMenu(user)
    await user.click(item('From transparency'))
    await vi.waitFor(() =>
      expect(setOwnMask).toHaveBeenCalledWith('doc', 'step', MADE),
    )

    vi.mocked(transparencyMask).mockRejectedValueOnce(new Error('No.'))
    await openMenu(user)
    await user.click(item('From transparency'))
    expect(await screen.findByRole('alert')).toHaveTextContent(/./)
  })
})
