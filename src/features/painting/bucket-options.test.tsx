import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { DOCUMENT_ID } from '@/test/document-fixtures'

import { BucketOptions } from './bucket-options'

beforeEach(() => {
  resetStores()
})

describe('the paint bucket options (painting decision 35)', () => {
  it('sets whether only joined pixels are filled', () => {
    render(<BucketOptions documentId={DOCUMENT_ID} />)

    fireEvent.click(screen.getByRole('switch', { name: 'Contiguous' }))

    expect(useUiStore.getState().bucket.contiguous).toBe(false)
  })

  it('sets the tolerance and opacity with sliders', () => {
    render(<BucketOptions documentId={DOCUMENT_ID} />)

    const tolerance = screen.getByRole('slider', { name: 'Tolerance' })
    tolerance.focus()
    fireEvent.keyDown(tolerance, { key: 'End' })
    expect(useUiStore.getState().bucket.tolerance).toBe(255)
    expect(screen.getByRole('slider', { name: 'Opacity' })).toBeInTheDocument()
  })
})
