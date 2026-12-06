import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { StatusBar, StatusItem } from './status-bar'

describe('StatusBar', () => {
  it('is a named group of items, each a label and its value', () => {
    render(
      <StatusBar label="Canvas status">
        <StatusItem label="Canvas">640 × 480 px</StatusItem>
        <StatusItem label="Zoom">100%</StatusItem>
      </StatusBar>,
    )

    const bar = screen.getByRole('group', { name: 'Canvas status' })
    expect(
      within(bar)
        .getAllByRole('term')
        .map((each) => each.textContent),
    ).toEqual(['Canvas', 'Zoom'])
    expect(
      within(bar)
        .getAllByRole('definition')
        .map((each) => each.textContent),
    ).toEqual(['640 × 480 px', '100%'])
  })

  it('is not a live region, so moving the pointer is not read out at every step', () => {
    render(
      <StatusBar label="Canvas status">
        <StatusItem label="Cursor">1, 2</StatusItem>
      </StatusBar>,
    )

    const bar = screen.getByRole('group', { name: 'Canvas status' })
    expect(bar).not.toHaveAttribute('aria-live')
    expect(bar.querySelector('[aria-live]')).toBeNull()
  })
})
