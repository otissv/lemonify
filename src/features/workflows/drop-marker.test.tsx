import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { DropMarker } from '@/features/workflows/drop-marker'

const RECT = { x: 10, y: 20, width: 4, height: 176 }

describe('DropMarker', () => {
  it('shows where a dragged node will go, at its place on the diagram', () => {
    const { container } = render(<DropMarker rect={RECT} />)
    const marker = container.querySelector('[data-slot="drop-marker"]')
    expect(marker).toHaveAttribute('data-state', 'allowed')
    expect(marker).toHaveStyle({
      transform: 'translate(10px, 20px)',
      width: '4px',
      height: '176px',
    })
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('shows a place that is refused, and says why', () => {
    const { container } = render(
      <DropMarker
        rect={RECT}
        refusal="A group cannot hold an embedded document layer."
      />,
    )
    expect(
      container.querySelector('[data-slot="drop-marker"]'),
    ).toHaveAttribute('data-state', 'refused')
    expect(screen.getByRole('status')).toHaveTextContent(
      'A group cannot hold an embedded document layer.',
    )
  })
})
