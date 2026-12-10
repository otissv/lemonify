import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { StepMaskButton } from '@/features/masks/step-mask-button'
import { transparencyMask } from '@/features/masks/transparency-mask-functions'
import { setOwnMask } from '@/features/pipeline/pipeline-actions'
import { resetStores } from '@/store/reset-stores'

vi.mock('@/features/masks/transparency-mask-functions', () => ({
  transparencyMask: vi.fn(),
}))
vi.mock('@/features/pipeline/pipeline-actions', async (original) => ({
  ...(await original<Record<string, unknown>>()),
  setOwnMask: vi.fn(),
}))

const MASK = { density: 100, steps: [], enabled: true, pinned: false }
const ITEM = /From transparency/

interface Shown {
  masked?: boolean
  pixelLayer?: boolean
  hasPicture?: boolean
}

async function openMenu({
  masked = false,
  pixelLayer = true,
  hasPicture = true,
}: Shown = {}) {
  const user = userEvent.setup()
  render(
    <StepMaskButton
      documentId="doc"
      stepId="step"
      label="Photo"
      masked={masked}
      pixelLayer={pixelLayer}
      hasPicture={hasPicture}
      selected={false}
      colourReadable
    />,
  )
  screen.getAllByRole('button')[0]?.focus()
  await user.keyboard('{ArrowDown}')
  return user
}

describe('From transparency in the mask menu (masks decision 24)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(transparencyMask).mockReset()
    vi.mocked(setOwnMask).mockReset()
  })

  it('gives the layer the mask the core makes', async () => {
    vi.mocked(transparencyMask).mockResolvedValue(MASK)
    const user = await openMenu()

    await user.click(screen.getByRole('menuitemradio', { name: ITEM }))

    expect(transparencyMask).toHaveBeenCalledWith({
      data: { documentId: 'doc', layerId: 'step' },
    })
    await vi.waitFor(() =>
      expect(setOwnMask).toHaveBeenCalledWith('doc', 'step', MASK),
    )
  })

  it('says why when the core refuses', async () => {
    vi.mocked(transparencyMask).mockRejectedValue(
      new Error('That layer has nothing to read.'),
    )
    const user = await openMenu()

    await user.click(screen.getByRole('menuitemradio', { name: ITEM }))

    expect(await screen.findByRole('alert')).toHaveTextContent(/./)
    expect(setOwnMask).not.toHaveBeenCalled()
  })

  it('is offered on pixel layers only', async () => {
    await openMenu({ pixelLayer: false })

    expect(screen.queryByRole('menuitemradio', { name: ITEM })).toBeNull()
  })

  it.each([{ shown: { masked: true } }, { shown: { hasPicture: false } }])(
    'is greyed out when it cannot be used: $shown',
    async ({ shown }) => {
      await openMenu(shown)

      expect(screen.getByRole('menuitemradio', { name: ITEM })).toHaveAttribute(
        'aria-disabled',
        'true',
      )
    },
  )
})
