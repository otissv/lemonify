import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { LIBRARY_TILE_COLUMNS } from '@/features/library/library-parts'
import { LutGrid } from '@/features/library/lut-grid'

describe('LutGrid', () => {
  it('lays LUTs out in tiles the size of the image tiles', () => {
    render(
      <LutGrid
        luts={[]}
        selectedIds={new Set()}
        onSelect={vi.fn()}
        onSelectAll={vi.fn()}
        onClearSelection={vi.fn()}
      />,
    )

    expect(screen.getByRole('list', { name: 'LUTs' })).toHaveClass(
      LIBRARY_TILE_COLUMNS,
    )
    expect(LIBRARY_TILE_COLUMNS).toBe(
      'grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]',
    )
  })
})
