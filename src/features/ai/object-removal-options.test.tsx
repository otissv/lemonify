import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { useObjectRemovalStore } from '@/store/object-removal-store'
import { resetStores } from '@/store/reset-stores'
import { DOCUMENT_ID, documentView } from '@/test/document-fixtures'

import { ObjectRemovalOptions } from './object-removal-options'
import { ObjectRemovalError } from './object-removal-run'

const apply = vi.fn()
const made = vi.fn()

vi.mock('./object-removal-run', async (original) => {
  const actual = await original<typeof import('./object-removal-run')>()
  return {
    ...actual,
    ObjectRemovalRun: class {
      constructor(...args: unknown[]) {
        made(...args)
      }
      apply = apply
    },
  }
})

const VIEW = documentView()
const FIRST = VIEW.pipeline.steps[0]
if (FIRST === undefined || !isPixelLayer(FIRST))
  throw new Error('The fixture has no pixel layer.')
const LAYER = FIRST

function renderOptions(): void {
  render(
    <ObjectRemovalOptions
      documentId={DOCUMENT_ID}
      target={{ kind: 'layer', step: LAYER }}
    />,
  )
}

function paint(): void {
  act(() => {
    useObjectRemovalStore
      .getState()
      .beginStroke(DOCUMENT_ID, LAYER.id, { x: 1, y: 1 })
  })
}

beforeEach(() => {
  resetStores()
  apply.mockReset()
  made.mockReset()
})

describe('Object removal in Tool options (AI tools decisions 16 to 20)', () => {
  it('offers Apply, Undo and Clear only once something is painted on the layer', () => {
    renderOptions()
    expect(screen.getByRole('button', { name: 'Apply' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeDisabled()
    expect(screen.getByRole('button', { name: 'Clear' })).toBeDisabled()
    paint()
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    expect(screen.getByRole('button', { name: 'Undo' })).toBeEnabled()
  })

  it('takes back the last stroke, and clears them all', () => {
    renderOptions()
    paint()
    paint()
    fireEvent.click(screen.getByRole('button', { name: 'Undo' }))
    expect(
      useObjectRemovalStore.getState().areas[DOCUMENT_ID]?.strokes,
    ).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: 'Clear' }))
    expect(useObjectRemovalStore.getState().areas[DOCUMENT_ID]).toBeUndefined()
  })

  it('sets the size of the brush', () => {
    renderOptions()
    const size = screen.getByRole('slider', { name: 'Size' })
    size.focus()
    fireEvent.keyDown(size, { key: 'ArrowRight' })
    expect(useObjectRemovalStore.getState().brushSize).toBe(41)
  })

  it('fills the painted area on the server, and clears the painting once the layer is added', async () => {
    apply.mockResolvedValue(undefined)
    renderOptions()
    paint()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    })
    expect(made).toHaveBeenCalledWith(
      { documentId: DOCUMENT_ID, layerId: LAYER.id },
      { browser: false },
    )
    expect(apply.mock.calls[0]?.[0]).toEqual({
      strokes: [{ radius: 20, points: [{ x: 1, y: 1 }] }],
      rectangles: [],
    })
    expect(useObjectRemovalStore.getState().areas[DOCUMENT_ID]).toBeUndefined()
  })

  it('shows why it stopped, and keeps the painting', async () => {
    apply.mockRejectedValue(
      new ObjectRemovalError('Paint over what to remove.'),
    )
    renderOptions()
    paint()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    })
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Paint over what to remove.',
    )
    expect(
      useObjectRemovalStore.getState().areas[DOCUMENT_ID]?.strokes,
    ).toHaveLength(1)
  })

  it('shows how far it has got, with Cancel that stops it', async () => {
    let signal: AbortSignal | undefined
    apply.mockImplementation(
      (
        _area,
        given: AbortSignal,
        progress: (phase: string, fraction: number) => void,
      ) => {
        signal = given
        progress('working', 0.5)
        return new Promise<void>((resolve) =>
          given.addEventListener('abort', () => resolve()),
        )
      },
    )
    renderOptions()
    paint()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'Removing the object… 50%',
    )
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Cancel' }))
    })
    expect(signal?.aborted).toBe(true)
    expect(screen.getByRole('button', { name: 'Apply' })).toBeEnabled()
    expect(
      useObjectRemovalStore.getState().areas[DOCUMENT_ID]?.strokes,
    ).toHaveLength(1)
  })

  it('says when the server runs it on the CPU (AI tools decision 49)', async () => {
    apply.mockImplementation(
      (
        _area,
        given: AbortSignal,
        progress: (phase: string, fraction: number) => void,
      ) => {
        progress('working-on-cpu', 0.5)
        return new Promise<void>((resolve) =>
          given.addEventListener('abort', () => resolve()),
        )
      },
    )
    renderOptions()
    paint()
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Apply' }))
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'Removing the object on the CPU (not enough graphics memory)… 50%',
    )
  })

  it('offers no Apply when the selected step is not a pixel layer', () => {
    render(<ObjectRemovalOptions documentId={DOCUMENT_ID} />)
    expect(screen.queryByRole('button', { name: 'Apply' })).toBeNull()
  })
})
