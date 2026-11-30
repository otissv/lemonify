import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { MoveToItems, MoveToMenu } from '@/features/tools/move-to'

const PLACES = [
  { key: 'top', label: 'Top of the pipeline' },
  { key: 'g1', label: 'Look' },
  {
    key: 'g2',
    label: 'Look › Inner',
    problem: 'A group cannot hold an embedded document layer.',
  },
]

describe('MoveToMenu', () => {
  it('lists the places, and chooses one from the keyboard', async () => {
    const user = userEvent.setup()
    const onChoose = vi.fn()
    render(<MoveToMenu label="Blur" places={PLACES} onChoose={onChoose} />)

    const trigger = screen.getByRole('button', { name: 'Move Blur to…' })
    trigger.focus()
    await user.keyboard('{Enter}')
    const menu = await screen.findByRole('menu')
    expect(
      within(menu).getByRole('group', { name: 'Move to' }),
    ).toBeInTheDocument()
    await user.keyboard('{ArrowDown}{Enter}')

    expect(onChoose).toHaveBeenCalledTimes(1)
    expect(onChoose).toHaveBeenCalledWith(PLACES[1])
  })

  it('shows a place that cannot take the step, with the reason, and does not choose it', async () => {
    const user = userEvent.setup()
    const onChoose = vi.fn()
    render(<MoveToMenu label="Blur" places={PLACES} onChoose={onChoose} />)

    await user.click(screen.getByRole('button', { name: 'Move Blur to…' }))
    const refused = screen.getByRole('menuitem', { name: /Look › Inner/ })
    expect(refused).toHaveAttribute('aria-disabled', 'true')
    expect(refused).toHaveTextContent(
      'A group cannot hold an embedded document layer.',
    )
    await user.click(refused)
    expect(onChoose).not.toHaveBeenCalled()
  })

  it('cannot be opened when there is nowhere else to go', () => {
    render(<MoveToMenu label="Blur" places={[]} onChoose={vi.fn()} />)
    expect(screen.getByRole('button', { name: 'Move Blur to…' })).toBeDisabled()
  })
})

describe('MoveToItems', () => {
  it('cuts a long place name short, with the whole name on hover', async () => {
    const user = userEvent.setup()
    const label =
      'Look › Brand watermark, bottom right, forty percent opacity, final'
    render(
      <MoveToMenu
        label="Blur"
        places={[{ key: 'g', label }]}
        onChoose={vi.fn()}
      />,
    )

    await user.click(screen.getByRole('button', { name: 'Move Blur to…' }))
    const name = screen.getByText(label)
    expect(name).toHaveClass('truncate')
    expect(name).toHaveAttribute('title', label)
  })

  it('fits in another menu beside its other items', async () => {
    const user = userEvent.setup()
    const onChoose = vi.fn()
    render(
      <DropdownMenu>
        <DropdownMenuTrigger>More</DropdownMenuTrigger>
        <DropdownMenuContent>
          <MoveToItems places={PLACES} onChoose={onChoose} />
        </DropdownMenuContent>
      </DropdownMenu>,
    )

    await user.click(screen.getByRole('button', { name: 'More' }))
    await user.click(
      screen.getByRole('menuitem', { name: 'Top of the pipeline' }),
    )
    expect(onChoose).toHaveBeenCalledWith(PLACES[0])
  })
})
