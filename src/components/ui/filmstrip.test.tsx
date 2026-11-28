import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import { Filmstrip, FilmstripItem } from '@/components/ui/filmstrip'

function renderStrip(selected: string, onSelect = vi.fn()) {
  render(
    <Filmstrip label="Pictures">
      <FilmstripItem
        value="a"
        label="a.jpg"
        imageUrl="/a"
        selected={selected === 'a'}
        onSelect={onSelect}
      />
      <FilmstripItem
        value="b"
        label="b.png"
        imageUrl="/b"
        selected={selected === 'b'}
        onSelect={onSelect}
      />
      <FilmstripItem
        value="c"
        label="c.webp"
        imageUrl="/c"
        selected={selected === 'c'}
        onSelect={onSelect}
      />
    </Filmstrip>,
  )
  return onSelect
}

function option(name: string): HTMLElement {
  return screen.getByRole('option', { name })
}

describe('Filmstrip', () => {
  it('shows each item as its picture alone, named for assistive technology, and marks the selected one', () => {
    renderStrip('b')

    const strip = screen.getByRole('listbox', { name: 'Pictures' })
    expect(strip).toHaveAttribute('aria-orientation', 'horizontal')
    expect(
      screen
        .getAllByRole('option')
        .map((item) => item.getAttribute('aria-label')),
    ).toEqual(['a.jpg', 'b.png', 'c.webp'])
    expect(strip.textContent).toBe('')
    expect(option('a.jpg')).toHaveAttribute('title', 'a.jpg')
    expect(option('b.png')).toHaveAttribute('aria-selected', 'true')
    expect(option('a.jpg')).toHaveAttribute('aria-selected', 'false')
    expect(option('a.jpg').querySelector('img')).toHaveAttribute('src', '/a')
  })

  it('is reached with Tab on the selected item only', () => {
    renderStrip('b')

    expect(option('b.png')).toHaveAttribute('tabindex', '0')
    expect(option('a.jpg')).toHaveAttribute('tabindex', '-1')
    expect(option('c.webp')).toHaveAttribute('tabindex', '-1')
  })

  it('selects an item that is clicked', async () => {
    const onSelect = renderStrip('a')

    await userEvent.setup().click(option('c.webp'))

    expect(onSelect).toHaveBeenCalledWith('c')
  })

  it('moves along with the arrow keys, Home and End, and selects with Enter or Space', () => {
    const onSelect = renderStrip('a')
    option('a.jpg').focus()

    fireEvent.keyDown(option('a.jpg'), { key: 'ArrowRight' })
    expect(option('b.png')).toHaveFocus()
    fireEvent.keyDown(option('b.png'), { key: 'ArrowRight' })
    fireEvent.keyDown(option('c.webp'), { key: 'ArrowRight' })
    expect(option('c.webp')).toHaveFocus()
    fireEvent.keyDown(option('c.webp'), { key: 'ArrowLeft' })
    expect(option('b.png')).toHaveFocus()
    fireEvent.keyDown(option('b.png'), { key: 'Home' })
    expect(option('a.jpg')).toHaveFocus()
    fireEvent.keyDown(option('a.jpg'), { key: 'End' })
    expect(option('c.webp')).toHaveFocus()
    expect(onSelect).not.toHaveBeenCalled()

    fireEvent.keyDown(option('c.webp'), { key: 'Enter' })
    expect(onSelect).toHaveBeenLastCalledWith('c')
    fireEvent.keyDown(option('b.png'), { key: ' ' })
    expect(onSelect).toHaveBeenLastCalledWith('b')
  })

  it('removes an item with the small button in its corner or the Delete key, without selecting it', async () => {
    const onSelect = vi.fn()
    const onRemove = vi.fn()
    render(
      <Filmstrip label="Pictures">
        <FilmstripItem
          value="a"
          label="a.jpg"
          imageUrl="/a"
          selected
          onSelect={onSelect}
          onRemove={onRemove}
        />
        <FilmstripItem
          value="b"
          label="b.png"
          imageUrl="/b"
          selected={false}
          onSelect={onSelect}
          onRemove={onRemove}
        />
      </Filmstrip>,
    )

    await userEvent.setup().click(screen.getByTitle('Remove b.png'))
    expect(onRemove).toHaveBeenLastCalledWith('b')

    expect(option('a.jpg')).toHaveAttribute('aria-keyshortcuts', 'Delete')
    fireEvent.keyDown(option('a.jpg'), { key: 'Delete' })
    expect(onRemove).toHaveBeenLastCalledWith('a')
    fireEvent.keyDown(option('a.jpg'), { key: 'Backspace' })
    expect(onRemove).toHaveBeenCalledTimes(3)
    expect(onSelect).not.toHaveBeenCalled()
  })

  it('has no remove button when the item cannot be removed', () => {
    renderStrip('a')

    expect(screen.queryByTitle(/^Remove/)).not.toBeInTheDocument()
    expect(option('a.jpg')).not.toHaveAttribute('aria-keyshortcuts')
  })
})
