import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { chosenSource } from '@/features/painting/clone-source'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  baseLayer,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { DEFAULT_CLONE_SETTINGS, DEFAULT_HEAL_SETTINGS } from './brush-settings'
import { CloneOptions, HealOptions } from './sampled-options'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

const LAYER_ID = baseLayer('any').id

function load(): void {
  loadDocumentIntoEditor(documentView())
  useUiStore.getState().selectStep(DOCUMENT_ID, LAYER_ID)
}

describe('the clone and heal options (decisions 29 to 33)', () => {
  beforeEach(() => {
    resetStores()
  })

  it('says what each tool does, with the full brush, aligned and the sampling toggle', () => {
    load()
    render(<CloneOptions documentId={DOCUMENT_ID} />)

    expect(
      screen.getByText(
        "Copies the layer's own pixels from the source under the brush.",
      ),
    ).toBeInTheDocument()
    for (const name of ['Size', 'Hardness', 'Opacity', 'Flow', 'Spacing']) {
      expect(screen.getByRole('slider', { name })).toBeInTheDocument()
    }
    expect(
      screen.getByRole('switch', {
        name: "Aligned: keep the source's distance between strokes",
      }),
    ).toBeChecked()
    expect(
      screen.getByRole('switch', { name: 'Copy what this stroke paints' }),
    ).not.toBeChecked()
    expect(
      screen.getByRole('button', { name: 'Set source' }),
    ).toBeInTheDocument()
  })

  it("changes the heal's own settings and leaves the clone's alone", async () => {
    const user = userEvent.setup()
    load()
    render(<HealOptions documentId={DOCUMENT_ID} />)

    await user.click(
      screen.getByRole('switch', {
        name: "Aligned: keep the source's distance between strokes",
      }),
    )
    await user.click(
      screen.getByRole('switch', { name: 'Copy what this stroke paints' }),
    )

    expect(useUiStore.getState().heal).toEqual({
      ...DEFAULT_HEAL_SETTINGS,
      aligned: false,
      sampling: 'live',
    })
    expect(useUiStore.getState().clone).toEqual(DEFAULT_CLONE_SETTINGS)
  })

  it('"Set source" has the next press on the canvas set it, and says whether the layer has a source', async () => {
    const user = userEvent.setup()
    load()
    render(<CloneOptions documentId={DOCUMENT_ID} />)
    expect(screen.getByText(/No source yet/)).toBeInTheDocument()

    await user.click(screen.getByRole('button', { name: 'Set source' }))
    expect(useUiStore.getState().pickingSource).toBe('clone')
    expect(
      screen.getByRole('button', {
        name: 'Press the canvas to set the source',
      }),
    ).toHaveAttribute('aria-pressed', 'true')

    useUiStore
      .getState()
      .setSource('clone', chosenSource(LAYER_ID, { x: 1, y: 1 }))
    expect(await screen.findByText(/Source set/)).toBeInTheDocument()
  })
})
