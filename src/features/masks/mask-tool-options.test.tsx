import { act, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it } from 'vitest'

import type { LayerTarget } from '@/features/layer-tools/layer-target'
import { REVEAL_ALL } from '@/features/masks/mask'
import { BrushOptions } from '@/features/painting/brush-options'
import { EraserOptions } from '@/features/painting/eraser-options'
import { GradientOptions } from '@/features/painting/gradient-options'
import { SHAPE_KIND_OPTIONS } from '@/features/painting/shape-options'
import { createMaskLayerStep } from '@/features/pipeline/pipeline'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { DOCUMENT_ID } from '@/test/document-fixtures'

const ON_MASK: LayerTarget = {
  kind: 'mask',
  of: 'mask',
  step: createMaskLayerStep(REVEAL_ALL),
}

beforeEach(() => {
  resetStores()
})

describe("the layer tools' options on a mask (masks decisions 10 and 18)", () => {
  it("gives the brush the mask's greys in place of its colour, swapped and set back with buttons", async () => {
    const user = userEvent.setup()
    render(<BrushOptions documentId={DOCUMENT_ID} target={ON_MASK} />)

    expect(screen.queryByRole('button', { name: 'Colour' })).toBeNull()
    expect(screen.getByRole('slider', { name: 'Foreground' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    )
    expect(screen.getByRole('slider', { name: 'Background' })).toHaveAttribute(
      'aria-valuenow',
      '255',
    )
    await user.click(screen.getByRole('button', { name: 'Swap' }))
    expect(useUiStore.getState().maskColours).toEqual({
      foreground: '#ffffff',
      background: '#000000',
    })
    await user.click(screen.getByRole('button', { name: 'Black and white' }))
    expect(useUiStore.getState().maskColours).toEqual({
      foreground: '#000000',
      background: '#ffffff',
    })
  })

  it('sets a grey with its slider, from the keyboard', async () => {
    const user = userEvent.setup()
    render(<EraserOptions documentId={DOCUMENT_ID} target={ON_MASK} />)

    screen.getByRole('slider', { name: 'Background' }).focus()
    await user.keyboard('{ArrowLeft}')

    expect(useUiStore.getState().maskColours.background).toBe('#fefefe')
  })

  it('gives the shapes and the gradient how their part joins and its strength', async () => {
    const user = userEvent.setup()
    const Rectangle = SHAPE_KIND_OPTIONS.rectangle
    const { unmount } = render(
      <Rectangle documentId={DOCUMENT_ID} target={ON_MASK} />,
    )

    await user.click(screen.getByRole('radio', { name: 'Intersect' }))
    expect(useUiStore.getState().maskPart.mode).toBe('intersect')
    expect(screen.getByRole('slider', { name: 'Strength' })).toBeInTheDocument()
    expect(screen.queryByRole('slider', { name: 'Brush size' })).toBeNull()
    unmount()

    render(<GradientOptions documentId={DOCUMENT_ID} target={ON_MASK} />)
    expect(screen.getByRole('radio', { name: 'Radial' })).toBeInTheDocument()
    expect(screen.getByRole('radio', { name: 'Intersect' })).toBeChecked()
    act(() => {
      useUiStore.getState().setMaskPart({ strength: 30 })
    })
    expect(screen.getByRole('slider', { name: 'Strength' })).toHaveAttribute(
      'aria-valuenow',
      '30',
    )
  })
})
