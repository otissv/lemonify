import { act, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { resetStores } from '@/store/reset-stores'
import { useColourPickStore } from '@/features/colour/colour-pick'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { BrushOptions } from './brush-options'
import {
  DEFAULT_BRUSH_SETTINGS,
  DEFAULT_ERASER_SETTINGS,
} from './brush-settings'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const LAYER_ID = baseLayer('any').id
const HEAD = '00000000-0000-4000-8000-000000000001'

function load(painted: boolean): void {
  const view = documentView([createSharpStep('blur', { sigma: 1 })])
  const [base, ...rest] = view.pipeline.steps
  if (base === undefined) throw new Error('no base layer')
  const layer = painted ? { ...base, painting: { head: HEAD, count: 1 } } : base
  loadDocumentIntoEditor({
    ...view,
    pipeline: { ...view.pipeline, steps: [layer, ...rest] },
  })
  useUiStore.getState().selectStep(DOCUMENT_ID, LAYER_ID)
}

describe('BrushOptions', () => {
  beforeEach(() => {
    resetStores()
    useColourPickStore.getState().reset()
    vi.mocked(applyEdit).mockClear()
  })

  it('offers no eraser: that is a tool of its own', () => {
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    expect(screen.queryByRole('radio')).not.toBeInTheDocument()
    expect(screen.queryByText(/eraser/i)).not.toBeInTheDocument()
  })

  it("changes the brush's settings with its sliders, kept for this browser", async () => {
    const user = userEvent.setup()
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    const size = screen.getByRole('slider', { name: 'Size' })
    size.focus()
    await user.keyboard('{ArrowRight}')

    expect(useUiStore.getState().brush.size).toBe(
      DEFAULT_BRUSH_SETTINGS.size + 1,
    )
    expect(useUiStore.getState().eraser).toEqual(DEFAULT_ERASER_SETTINGS)
    for (const name of ['Hardness', 'Opacity', 'Flow', 'Spacing']) {
      expect(screen.getByRole('slider', { name })).toBeInTheDocument()
    }
  })

  it('turns pen pressure off and on', async () => {
    const user = userEvent.setup()
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    await user.click(
      screen.getByRole('switch', { name: 'Pen pressure changes the size' }),
    )
    expect(useUiStore.getState().brush.pressure).toBe(false)
  })

  it("takes any colour typed in the colour control's text box, kept as #rrggbb without opacity", async () => {
    const user = userEvent.setup()
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    const text = screen.getByRole('textbox', { name: 'Colour' })
    expect(text).toHaveValue(DEFAULT_BRUSH_SETTINGS.colour)
    await user.clear(text)
    await user.type(text, 'rgb 255, 128, 0')
    expect(useUiStore.getState().brush.colour).toBe('#ff8000')

    await user.clear(text)
    await user.type(text, 'rgb255,0,0,0.5')
    expect(useUiStore.getState().brush.colour).toBe('#ff0000')

    await user.clear(text)
    await user.type(text, 'HSB 240, 100, 100')
    expect(useUiStore.getState().brush.colour).toBe('#0000ff')
  })

  it('never clears the colour: the brush always has one', async () => {
    const user = userEvent.setup()
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    await user.clear(screen.getByRole('textbox', { name: 'Colour' }))

    expect(useUiStore.getState().brush.colour).toBe(
      DEFAULT_BRUSH_SETTINGS.colour,
    )
    expect(
      screen.queryByRole('button', { name: /^Clear Colour/ }),
    ).not.toBeInTheDocument()
  })

  it("opens the same colour picker as a tool's colour option, without opacity, which the brush has its own slider for", async () => {
    const user = userEvent.setup()
    useUiStore.getState().setBrush({ colour: '#00ff00' })
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    await user.click(screen.getByRole('button', { name: 'Colour picker' }))
    const picker = await screen.findByRole('dialog', { name: 'Colour picker' })

    expect(
      within(picker).getByRole('slider', { name: 'Saturation and brightness' }),
    ).toBeVisible()
    expect(within(picker).getByRole('slider', { name: 'Hue' })).toBeVisible()
    expect(
      within(picker).getByRole('img', { name: 'New colour' }),
    ).toBeVisible()
    expect(
      within(picker).getByRole('img', { name: 'Current colour' }),
    ).toBeVisible()
    expect(
      within(picker).queryByRole('slider', { name: 'Opacity' }),
    ).not.toBeInTheDocument()
    expect(
      within(picker).queryByRole('spinbutton', { name: 'Opacity' }),
    ).not.toBeInTheDocument()

    const red = within(picker).getByRole('spinbutton', { name: 'Red' })
    await user.clear(red)
    await user.type(red, '255')
    expect(useUiStore.getState().brush.colour).toBe('#ffff00')
  })

  it("takes the colour picked from the picture with the colour control's eyedropper", async () => {
    const user = userEvent.setup()
    useColourPickStore.getState().addSurface()
    load(false)
    render(<BrushOptions documentId={DOCUMENT_ID} />)

    await user.click(
      screen.getByRole('button', { name: 'Pick a colour from the picture' }),
    )
    act(() => {
      useColourPickStore.getState().finish({ r: 51, g: 102, b: 153, alpha: 1 })
    })

    expect(useUiStore.getState().brush.colour).toBe('#336699')
  })

  it("clears the selected layer's painting, and offers it only when the layer is painted", async () => {
    const user = userEvent.setup()
    load(false)
    const { unmount } = render(<BrushOptions documentId={DOCUMENT_ID} />)
    expect(
      screen.getByRole('button', { name: 'Clear painting' }),
    ).toBeDisabled()
    unmount()

    load(true)
    render(<BrushOptions documentId={DOCUMENT_ID} />)
    await user.click(screen.getByRole('button', { name: 'Clear painting' }))

    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'clear-painting',
      stepId: LAYER_ID,
    })
  })
})
