import { act, fireEvent, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { useGenerativeFillStore } from '@/store/generative-fill-store'
import { usePaintedAreaStore } from '@/store/painted-area-store'
import { resetStores } from '@/store/reset-stores'
import { DOCUMENT_ID, documentView } from '@/test/document-fixtures'

import { GenerativeFillOptions } from './generative-fill-options'
import { GenerativeFillError } from './generative-fill-run'

const generate = vi.fn()
const made = vi.fn()

vi.mock('./generative-fill-run', async (original) => {
  const actual = await original<typeof import('./generative-fill-run')>()
  return {
    ...actual,
    GenerativeFillRun: class {
      constructor(...args: unknown[]) {
        made(...args)
      }
      generate = generate
    },
  }
})

const VIEW = documentView()
const FIRST = VIEW.pipeline.steps[0]
if (FIRST === undefined || !isPixelLayer(FIRST))
  throw new Error('The fixture has no pixel layer.')
const LAYER = FIRST
const PAINTED = {
  strokes: [{ radius: 20, points: [{ x: 1, y: 1 }] }],
  rectangles: [],
}

function renderOptions(): void {
  render(
    <GenerativeFillOptions
      documentId={DOCUMENT_ID}
      target={{ kind: 'layer', step: LAYER }}
    />,
  )
}

function paint(): void {
  act(() => {
    usePaintedAreaStore
      .getState()
      .beginStroke(DOCUMENT_ID, LAYER.id, { x: 1, y: 1 })
  })
}

function write(label: string, text: string): void {
  fireEvent.change(screen.getByLabelText(label), { target: { value: text } })
}

async function click(name: string): Promise<void> {
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name }))
  })
}

beforeEach(() => {
  resetStores()
  generate.mockReset()
  made.mockReset()
})

describe('Generative fill in Tool options (AI tools decision 104)', () => {
  it('offers Generate once something is painted on the layer and a prompt is written, with the shared brush', () => {
    renderOptions()
    expect(screen.getByRole('slider', { name: 'Size' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
    paint()
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
    write('Prompt', 'a wooden bench')
    expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled()
    write('Prompt', '   ')
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
  })

  it('fills on the server with a new seed, clears the painting, and shows the seed with Try again', async () => {
    generate.mockResolvedValue(1234)
    renderOptions()
    paint()
    write('Prompt', ' a wooden bench ')
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull()
    await click('Generate')
    expect(made).toHaveBeenCalledWith({
      documentId: DOCUMENT_ID,
      layerId: LAYER.id,
    })
    expect(generate.mock.calls[0]?.[0]).toEqual({
      area: PAINTED,
      prompt: 'a wooden bench',
    })
    expect(usePaintedAreaStore.getState().areas[DOCUMENT_ID]).toBeUndefined()
    expect(screen.getByText('Seed 1234')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Try again' })).toBeEnabled()
  })

  it('fills the same area with the same prompt and a new seed on Try again', async () => {
    generate.mockResolvedValueOnce(1).mockResolvedValueOnce(2)
    renderOptions()
    paint()
    write('Prompt', 'a bench')
    await click('Generate')
    await click('Try again')
    expect(generate.mock.calls[1]?.[0]).toEqual({
      area: PAINTED,
      prompt: 'a bench',
    })
    expect(screen.getByText('Seed 2')).toBeInTheDocument()
    expect(
      useGenerativeFillStore.getState().documents[DOCUMENT_ID]?.lastFill?.seed,
    ).toBe(2)
  })

  it('fills with the seed given, and refuses one that is not a whole number from 0 to 2³² − 1', async () => {
    generate.mockResolvedValue(42)
    renderOptions()
    paint()
    write('Prompt', 'a bench')
    write('Seed', '1.5')
    expect(screen.getByText(/A seed is a whole number/)).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Generate' })).toBeDisabled()
    write('Seed', '42')
    await click('Generate')
    expect(generate.mock.calls[0]?.[0]).toEqual({
      area: PAINTED,
      prompt: 'a bench',
      seed: 42,
    })
  })

  it('shows why it stopped, and keeps the painting', async () => {
    generate.mockRejectedValue(
      new GenerativeFillError('Paint over where to fill.'),
    )
    renderOptions()
    paint()
    write('Prompt', 'a bench')
    await click('Generate')
    expect(screen.getByRole('alert')).toHaveTextContent(
      'Paint over where to fill.',
    )
    expect(
      usePaintedAreaStore.getState().areas[DOCUMENT_ID]?.strokes,
    ).toHaveLength(1)
  })

  it('shows how far it has got, with Cancel that stops it', async () => {
    let signal: AbortSignal | undefined
    generate.mockImplementation(
      (
        _ask,
        given: AbortSignal,
        progress: (phase: string, fraction: number) => void,
      ) => {
        signal = given
        progress('working', 0.5)
        return new Promise<undefined>((resolve) =>
          given.addEventListener('abort', () => resolve(undefined)),
        )
      },
    )
    renderOptions()
    paint()
    write('Prompt', 'a bench')
    await click('Generate')
    expect(screen.getByRole('status')).toHaveTextContent('Generating… 50%')
    await click('Cancel')
    expect(signal?.aborted).toBe(true)
    expect(screen.getByRole('button', { name: 'Generate' })).toBeEnabled()
    expect(
      usePaintedAreaStore.getState().areas[DOCUMENT_ID]?.strokes,
    ).toHaveLength(1)
  })

  it('offers no Generate when the selected step is not a pixel layer', () => {
    render(<GenerativeFillOptions documentId={DOCUMENT_ID} />)
    expect(screen.queryByRole('button', { name: 'Generate' })).toBeNull()
  })
})

describe('a fill after the tool is closed', () => {
  it('keeps running, shows how far it has got when the tool is opened again, and stops only on Cancel', async () => {
    let signal: AbortSignal | undefined
    generate.mockImplementation(
      (_ask, given: AbortSignal, progress: (p: string, f: number) => void) => {
        signal = given
        progress('working', 0.4)
        return new Promise<undefined>((resolve) =>
          given.addEventListener('abort', () => resolve(undefined)),
        )
      },
    )
    const view = render(
      <GenerativeFillOptions
        documentId={DOCUMENT_ID}
        target={{ kind: 'layer', step: LAYER }}
      />,
    )
    paint()
    write('Prompt', 'a white dove')
    await click('Generate')
    view.unmount()
    expect(signal?.aborted).toBe(false)

    renderOptions()
    expect(screen.getByRole('status')).toHaveTextContent('Generating… 40%')
    await click('Cancel')
    expect(signal?.aborted).toBe(true)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
