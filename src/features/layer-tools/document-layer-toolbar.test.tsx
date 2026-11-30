import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { RiBrushLine, RiDragMoveLine } from '@remixicon/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { DocumentLayerToolbar } from '@/features/layer-tools/document-layer-toolbar'
import type { LayerToolDefinition } from '@/features/layer-tools/layer-tool'
import { createSharpStep } from '@/features/pipeline/pipeline'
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

function NoOptions(): React.JSX.Element {
  return <p>No options</p>
}

const ANY_LAYER: LayerToolDefinition = {
  id: 'any-layer',
  label: 'Any layer',
  Icon: RiDragMoveLine,
  unusableReason: (step) =>
    step === undefined ? 'Select a layer in the sidebar first.' : undefined,
  Options: NoOptions,
}

const BASE_ONLY: LayerToolDefinition = {
  id: 'base-only',
  label: 'Base only',
  Icon: RiBrushLine,
  unusableReason: (step) =>
    step?.id === BASE_ID ? undefined : 'Works on the first layer only.',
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
    loadDocumentIntoEditor(documentView([BLUR]))
  })

  it('is a vertical toolbar of icon buttons, one for every tool in the order given', () => {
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
    expect(useUiStore.getState().layerTool).toBe('any-layer')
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

  it('shows every tool, greying out one that does not fit the selected layer with a hint saying why', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)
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

  it('asks each tool about the step selected in this document, and about nothing when none is', () => {
    renderToolbar()

    expect(button('Any layer')).toHaveAccessibleDescription(
      'Select a layer in the sidebar first.',
    )
    expect(button('Base only')).toHaveAttribute('aria-disabled', 'true')
  })

  it('keeps a picked tool picked, but greyed, when the selection moves to a layer it does not fit', async () => {
    const user = userEvent.setup()
    useUiStore.getState().selectStep(DOCUMENT_ID, BASE_ID)
    renderToolbar()
    await user.click(button('Base only'))

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, BLUR.id)
    })

    expect(
      await within(toolbar()).findByRole('button', { name: 'Base only' }),
    ).toHaveAttribute('aria-disabled', 'true')
    expect(button('Base only')).toHaveAttribute('aria-pressed', 'true')
    expect(useUiStore.getState().layerTool).toBe('base-only')
  })
})
