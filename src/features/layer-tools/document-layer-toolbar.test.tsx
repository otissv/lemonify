import { act, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import {
  RiBrushLine,
  RiCircleLine,
  RiDragMoveLine,
  RiSquareLine,
} from '@remixicon/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { DocumentLayerToolbar } from '@/features/layer-tools/document-layer-toolbar'
import type {
  LayerToolDefinition,
  LayerToolEntry,
  LayerToolGroupDefinition,
} from '@/features/layer-tools/layer-tool'
import { LAYER_TOOLS } from '@/features/layer-tools/document-layer-tools'
import { REVEAL_ALL, asStepMask } from '@/features/masks/mask'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import {
  createMaskLayerStep,
  createSharpStep,
} from '@/features/pipeline/pipeline'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { Tool, useUiStore } from '@/store/ui-store'
import { resetStores } from '@/store/reset-stores'

const BASE_ID = baseLayer('any').id
const BLUR = createSharpStep('blur', { sigma: 1 })
const OTHER = createPixelLayerStep()
const MASKED = { ...createPixelLayerStep(), mask: asStepMask(REVEAL_ALL) }
const MASK_LAYER = createMaskLayerStep(REVEAL_ALL)

function NoOptions(): React.JSX.Element {
  return <p>No options</p>
}

/** Stand-ins under the ids of tools a pixel layer lists, so the toolbar shows them on one. */
const ANY_LAYER: LayerToolDefinition = {
  id: 'smudge',
  label: 'Any layer',
  Icon: RiDragMoveLine,
  Options: NoOptions,
}

const BASE_ONLY: LayerToolDefinition = {
  id: 'clone',
  label: 'Base only',
  Icon: RiBrushLine,
  unusableReason: (target) =>
    target.step.id === BASE_ID ? undefined : 'Works on the first layer only.',
  Options: NoOptions,
}

const TOOLS: ReadonlyArray<LayerToolDefinition> = [ANY_LAYER, BASE_ONLY]

function renderToolbar(): void {
  render(<DocumentLayerToolbar documentId={DOCUMENT_ID} tools={TOOLS} />)
}

function toolbar(): HTMLElement {
  return screen.getByRole('toolbar', { name: 'Layer tools' })
}

function button(name: string): HTMLElement {
  return within(toolbar()).getByRole('button', { name })
}

describe('DocumentLayerToolbar', () => {
  beforeEach(() => {
    resetStores()
    loadDocumentIntoEditor(documentView([OTHER, BLUR, MASKED, MASK_LAYER]))
  })

  it('is a vertical toolbar of icon buttons, one for every tool in the order given', () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    renderToolbar()

    expect(toolbar()).toHaveAttribute('aria-orientation', 'vertical')
    const buttons = within(toolbar()).getAllByRole('button')
    expect(buttons.map((each) => each.getAttribute('aria-label'))).toEqual([
      'Any layer',
      'Base only',
    ])
    for (const each of buttons) {
      expect(each).not.toHaveTextContent(/\S/)
      expect(each.querySelector('svg')).toHaveAttribute('aria-hidden', 'true')
    }
  })

  it('puts what it is given before the tools, set apart by a line', () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    render(
      <DocumentLayerToolbar documentId={DOCUMENT_ID} tools={TOOLS}>
        <button type="button">First</button>
      </DocumentLayerToolbar>,
    )

    const buttons = within(toolbar()).getAllByRole('button')
    expect(
      buttons.map(
        (each) => each.textContent || each.getAttribute('aria-label'),
      ),
    ).toEqual(['First', 'Any layer', 'Base only'])
    expect(within(toolbar()).getByRole('separator')).toHaveAttribute(
      'aria-orientation',
      'horizontal',
    )
  })

  it('has no line when it is given nothing to put before the tools', () => {
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    renderToolbar()

    expect(within(toolbar()).queryByRole('separator')).not.toBeInTheDocument()
  })

  it('looks like a strip on the left of the sidebar', () => {
    renderToolbar()

    expect(toolbar()).toHaveClass(
      'bg-sidebar',
      'border-l',
      'border-sidebar-border',
    )
  })

  it('picks a tool and shows its options in the Tool options tab', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    renderToolbar()

    await user.click(button('Any layer'))

    expect(button('Any layer')).toHaveAttribute('aria-pressed', 'true')
    expect(button('Base only')).toHaveAttribute('aria-pressed', 'false')
    expect(useUiStore.getState().layerTool).toBe('smudge')
    expect(useUiStore.getState().activeTool).toBe(Tool.ToolOptions)
  })

  it('puts the tool down when it is clicked again, so no tool is picked', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    renderToolbar()

    await user.click(button('Any layer'))
    await user.click(button('Any layer'))

    expect(button('Any layer')).toHaveAttribute('aria-pressed', 'false')
    expect(useUiStore.getState().layerTool).toBeUndefined()
  })

  it('greys out a tool that works on the layer but cannot be used on it now, with a hint saying why', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, OTHER.id)
    renderToolbar()

    const greyed = button('Base only')
    expect(greyed).toHaveAttribute('aria-disabled', 'true')
    expect(greyed).toHaveAccessibleDescription('Works on the first layer only.')
    expect(greyed).toHaveAttribute(
      'title',
      'Base only: Works on the first layer only.',
    )
    expect(button('Any layer')).not.toHaveAttribute('aria-disabled')
    expect(button('Any layer')).toHaveAttribute('title', 'Any layer')

    await user.click(greyed)

    expect(useUiStore.getState().layerTool).toBeUndefined()
  })

  it('shows no tools for a step no layer tool works on, or when nothing is selected (painting decision 39)', () => {
    renderToolbar()
    expect(within(toolbar()).queryAllByRole('button')).toEqual([])

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)
    })
    expect(within(toolbar()).queryAllByRole('button')).toEqual([])
  })

  it("shows a mask's tools for a mask layer, and for a step's mask once it is clicked, sharing the pixel layer's definitions", () => {
    render(
      <DocumentLayerToolbar documentId={DOCUMENT_ID} tools={LAYER_TOOLS} />,
    )
    const labels = (): Array<string | null> =>
      within(toolbar())
        .getAllByRole('button')
        .map((each) => each.getAttribute('aria-label'))

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, MASK_LAYER.id)
    })
    expect(labels()).toEqual(['Brush', 'Eraser', 'Rectangle', 'Gradient'])

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, MASKED.id)
    })
    expect(labels()).toContain('Smudge')
    act(() => {
      useUiStore.getState().pickMask(DOCUMENT_ID, MASKED.id)
    })
    expect(labels()).toEqual(['Brush', 'Eraser', 'Rectangle', 'Gradient'])
  })

  it('keeps a picked tool picked, but greyed, when the selection moves to a layer it does not fit', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    renderToolbar()
    await user.click(button('Base only'))

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, OTHER.id)
    })

    expect(
      await within(toolbar()).findByRole('button', { name: 'Base only' }),
    ).toHaveAttribute('aria-disabled', 'true')
    expect(button('Base only')).toHaveAttribute('aria-pressed', 'true')
    expect(useUiStore.getState().layerTool).toBe('clone')
  })
})

const SQUARE: LayerToolDefinition = {
  ...ANY_LAYER,
  id: 'rectangle',
  label: 'Square',
  Icon: RiSquareLine,
}
const ROUND: LayerToolDefinition = {
  ...BASE_ONLY,
  id: 'line',
  label: 'Round',
  Icon: RiCircleLine,
}
const FIGURES: LayerToolGroupDefinition = {
  id: 'figures',
  label: 'Figures',
  tools: [SQUARE, ROUND],
}
const GROUPED: ReadonlyArray<LayerToolEntry> = [ANY_LAYER, FIGURES]

function renderGrouped(): void {
  render(<DocumentLayerToolbar documentId={DOCUMENT_ID} tools={GROUPED} />)
}

function groupButton(): HTMLElement {
  return within(toolbar()).getByRole('button', { name: /^(Square|Round)$/ })
}

describe('DocumentLayerToolbar, a group of tools (agent painting decision 9)', () => {
  beforeEach(() => {
    resetStores()
    loadDocumentIntoEditor(documentView([OTHER, BLUR, MASKED, MASK_LAYER]))
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('is one button showing its first tool, saying it has a menu, with a corner triangle', () => {
    renderGrouped()

    const buttons = within(toolbar()).getAllByRole('button')
    expect(buttons.map((each) => each.getAttribute('aria-label'))).toEqual([
      'Any layer',
      'Square',
    ])
    expect(groupButton()).toHaveAttribute('aria-haspopup', 'menu')
    expect(groupButton()).toHaveAttribute('aria-expanded', 'false')
    expect(
      groupButton().querySelector('[data-slot="tool-group-corner"]'),
    ).not.toBeNull()
  })

  it('picks the tool it shows when clicked, and puts it down when clicked again', async () => {
    const user = userEvent.setup()
    renderGrouped()

    await user.click(groupButton())
    expect(useUiStore.getState().layerTool).toBe('rectangle')
    expect(groupButton()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('menu')).toBeNull()

    await user.click(groupButton())
    expect(useUiStore.getState().layerTool).toBeUndefined()
  })

  it('opens a menu of its tools when right-clicked, the one shown checked', async () => {
    const user = userEvent.setup()
    renderGrouped()

    await user.pointer({ keys: '[MouseRight]', target: groupButton() })

    const menu = await screen.findByRole('menu', { name: 'Figures' })
    const items = within(menu).getAllByRole('menuitemradio')
    expect(items.map((each) => each.textContent)).toEqual(['Square', 'Round'])
    expect(items[0]).toHaveAttribute('aria-checked', 'true')
    expect(items[1]).toHaveAttribute('aria-checked', 'false')
    expect(useUiStore.getState().layerTool).toBeUndefined()
  })

  it('picks a tool from the menu, which the button then shows', async () => {
    const user = userEvent.setup()
    renderGrouped()

    await user.pointer({ keys: '[MouseRight]', target: groupButton() })
    await user.click(
      await screen.findByRole('menuitemradio', { name: 'Round' }),
    )

    expect(useUiStore.getState().layerTool).toBe('line')
    expect(useUiStore.getState().toolGroupChoices).toEqual({ figures: 'line' })
    expect(groupButton()).toHaveAccessibleName('Round')
    expect(groupButton()).toHaveAttribute('aria-pressed', 'true')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens the menu from the keyboard with ArrowDown, and picks with Enter', async () => {
    const user = userEvent.setup()
    renderGrouped()

    groupButton().focus()
    await user.keyboard('{ArrowDown}')
    expect(await screen.findByRole('menu', { name: 'Figures' })).toBeVisible()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('menu')).toBeNull()

    groupButton().focus()
    await user.keyboard('{Enter}')
    expect(useUiStore.getState().layerTool).toBe('rectangle')
    expect(screen.queryByRole('menu')).toBeNull()
  })

  it('opens the menu when held down, picking nothing when let go', () => {
    vi.useFakeTimers()
    renderGrouped()
    const held = groupButton()

    fireEvent.pointerDown(held, { button: 0, isPrimary: true, pointerId: 1 })
    act(() => {
      vi.advanceTimersByTime(500)
    })
    fireEvent.pointerUp(held, { button: 0, isPrimary: true, pointerId: 1 })
    fireEvent.click(held, { detail: 1 })

    expect(useUiStore.getState().openToolGroup).toBe('figures')
    expect(useUiStore.getState().layerTool).toBeUndefined()
  })

  it('picks the shown tool on a short press', () => {
    vi.useFakeTimers()
    renderGrouped()
    const pressed = groupButton()

    fireEvent.pointerDown(pressed, { button: 0, isPrimary: true, pointerId: 1 })
    act(() => {
      vi.advanceTimersByTime(100)
    })
    fireEvent.pointerUp(pressed, { button: 0, isPrimary: true, pointerId: 1 })
    fireEvent.click(pressed, { detail: 1 })
    act(() => {
      vi.advanceTimersByTime(1000)
    })

    expect(useUiStore.getState().layerTool).toBe('rectangle')
    expect(useUiStore.getState().openToolGroup).toBeUndefined()
  })

  it('opens its menu when the screen state asks', async () => {
    renderGrouped()

    act(() => {
      useUiStore.getState().setOpenToolGroup('figures')
    })

    expect(await screen.findByRole('menu', { name: 'Figures' })).toBeVisible()
  })

  it('greys out a menu item that cannot be used on the layer now, with its reason', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, OTHER.id)
    renderGrouped()

    expect(groupButton()).not.toHaveAttribute('aria-disabled')
    await user.pointer({ keys: '[MouseRight]', target: groupButton() })
    const round = await screen.findByRole('menuitemradio', { name: 'Round' })
    expect(round).toHaveAttribute('aria-disabled', 'true')
  })
})

describe('DocumentLayerToolbar, the keys that pick tools (agent painting decisions 10 and 11)', () => {
  beforeEach(() => {
    resetStores()
    loadDocumentIntoEditor(documentView([OTHER, BLUR, MASKED, MASK_LAYER]))
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
  })

  it("puts a tool's key in its title and announces it", () => {
    const brush: LayerToolDefinition = {
      ...ANY_LAYER,
      id: 'brush',
      label: 'Brush',
    }
    render(<DocumentLayerToolbar documentId={DOCUMENT_ID} tools={[brush]} />)

    expect(button('Brush')).toHaveAttribute('title', 'Brush (B)')
    expect(button('Brush')).toHaveAttribute('aria-keyshortcuts', 'B')
  })

  it('leaves the key out of a tool that has none', () => {
    renderToolbar()

    expect(button('Any layer')).toHaveAttribute('title', 'Any layer')
    expect(button('Any layer')).not.toHaveAttribute('aria-keyshortcuts')
  })

  it("shows a group's key on its button and beside each tool in its menu", async () => {
    const user = userEvent.setup()
    const shapes: LayerToolGroupDefinition = { ...FIGURES, id: 'shapes' }
    render(<DocumentLayerToolbar documentId={DOCUMENT_ID} tools={[shapes]} />)

    expect(groupButton()).toHaveAttribute('title', 'Square (U)')
    expect(groupButton()).toHaveAttribute('aria-keyshortcuts', 'U')
    await user.pointer({ keys: '[MouseRight]', target: groupButton() })
    const items = await screen.findAllByRole('menuitemradio')
    expect(items.map((each) => each.textContent)).toEqual(['SquareU', 'RoundU'])
    expect(items[1]).toHaveAccessibleName('Round')
  })
})
