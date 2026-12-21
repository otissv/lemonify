import { fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { DEFAULT_SHAPE_SETTINGS } from '@/features/painting/brush-settings'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { DOCUMENT_ID } from '@/test/document-fixtures'

import { ShapeOptions } from './shape-options'

beforeEach(() => {
  resetStores()
})

describe('a shape tool options (agent painting decision 8)', () => {
  it('has no picker of shapes, since each shape is a tool of its own', () => {
    render(<ShapeOptions documentId={DOCUMENT_ID} kind="rectangle" />)

    expect(screen.queryByRole('radiogroup')).toBeNull()
    expect(screen.queryByRole('radio')).toBeNull()
  })

  it('offers Fill for a closed shape, keeping it in that tool alone', () => {
    render(<ShapeOptions documentId={DOCUMENT_ID} kind="ellipse" />)

    fireEvent.click(screen.getByRole('switch', { name: 'Fill' }))

    expect(useUiStore.getState().shapes.ellipse.fill).toBe(true)
    expect(useUiStore.getState().shapes.rectangle).toEqual(
      DEFAULT_SHAPE_SETTINGS,
    )
    expect(screen.queryByRole('switch', { name: 'Closed' })).toBeNull()
  })

  it('offers no Fill or Closed for a line or a curve', () => {
    for (const kind of ['line', 'curve'] as const) {
      const { unmount } = render(
        <ShapeOptions documentId={DOCUMENT_ID} kind={kind} />,
      )

      expect(screen.queryByRole('switch', { name: 'Fill' })).toBeNull()
      expect(screen.queryByRole('switch', { name: 'Closed' })).toBeNull()
      unmount()
    }
  })

  it('offers Fill for a polyline only once it is closed', () => {
    render(<ShapeOptions documentId={DOCUMENT_ID} kind="polyline" />)

    expect(screen.getByRole('switch', { name: 'Fill' })).toBeDisabled()
    fireEvent.click(screen.getByRole('switch', { name: 'Closed' }))
    expect(useUiStore.getState().shapes.polyline.closed).toBe(true)
    expect(screen.getByRole('switch', { name: 'Fill' })).toBeEnabled()

    fireEvent.click(screen.getByRole('switch', { name: 'Fill' }))
    expect(useUiStore.getState().shapes.polyline.fill).toBe(true)
  })

  it("keeps the tool's own colour and brush, apart from the brush tool's", () => {
    render(<ShapeOptions documentId={DOCUMENT_ID} kind="line" />)

    expect(screen.getByRole('slider', { name: 'Size' })).toHaveAttribute(
      'aria-valuenow',
      String(DEFAULT_SHAPE_SETTINGS.size),
    )
    expect(screen.getByRole('slider', { name: 'Opacity' })).toBeInTheDocument()
    expect(screen.getByLabelText('Colour')).toBeInTheDocument()
  })

  it('says how its shape is drawn', () => {
    render(<ShapeOptions documentId={DOCUMENT_ID} kind="curve" />)

    expect(screen.getByText(/Click four points/)).toBeInTheDocument()
  })
})
