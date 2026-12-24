import { act, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DocumentView } from '@/features/documents/document-view'
import {
  showFrame,
  testFrame,
} from '@/features/documents/testing/engine-frames'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useEngineStatus } from '@/features/render-engine/use-render-engine'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/render-engine/use-render-engine', async (original) => ({
  ...(await original<
    typeof import('@/features/render-engine/use-render-engine')
  >()),
  useEngineStatus: vi.fn(),
}))

const canvasDrawn = vi.fn()

vi.mock('@/features/documents/canvas', () => ({
  Canvas: ({ picture }: { picture: unknown }) => {
    canvasDrawn(picture)
    return <div data-testid="canvas" />
  },
}))

const SIZE = { width: 40, height: 20 }

beforeEach(() => {
  resetStores()
  canvasDrawn.mockReset()
  vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.WebGpu)
  loadDocumentIntoEditor(documentView())
})

describe('the document’s picture while the engine draws frames of it (decision 41 of the browser preview to-do)', () => {
  it('is not drawn again by React for the next frame of the same picture, as each change of a stroke being drawn hands one over', () => {
    showFrame(DOCUMENT_ID, testFrame('saved', SIZE))
    renderWithQuery(<DocumentView id={DOCUMENT_ID} layerTools={[]} />)
    expect(screen.getByTestId('canvas')).toBeInTheDocument()
    const renders = canvasDrawn.mock.calls.length
    const [picture] = canvasDrawn.mock.calls.at(-1) ?? []

    for (const revision of [1, 2, 3]) {
      act(() => {
        showFrame(DOCUMENT_ID, testFrame(`saved/live/${revision}`, SIZE), true)
      })
    }

    expect(canvasDrawn).toHaveBeenCalledTimes(renders)
    expect(canvasDrawn.mock.calls.at(-1)?.[0]).toBe(picture)
  })

  it('is laid out again once the engine draws another picture', () => {
    showFrame(DOCUMENT_ID, testFrame('saved', SIZE))
    renderWithQuery(<DocumentView id={DOCUMENT_ID} layerTools={[]} />)
    const renders = canvasDrawn.mock.calls.length

    act(() => {
      showFrame(DOCUMENT_ID, testFrame('saved-again', SIZE))
    })

    expect(canvasDrawn.mock.calls.length).toBeGreaterThan(renders)
    expect(canvasDrawn.mock.calls.at(-1)?.[0]).toMatchObject({
      of: DOCUMENT_ID,
      shown: { picture: 'saved-again' },
    })
  })
})
