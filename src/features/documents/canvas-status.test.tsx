import { act, screen } from '@testing-library/react'
import { Profiler } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AiGeneratingBadge,
  CanvasBadges,
  DrawTimingBadge,
  FrameRateBadge,
  MaskViewBadge,
  QuickMaskBadge,
  RenderingBadge,
} from '@/features/documents/canvas-status'
import {
  DrawStep,
  drawTimings,
  reportDrawTiming,
} from '@/features/documents/draw-timings'
import { PictureSourceKind } from '@/features/documents/picture-source'
import type { PictureSource } from '@/features/documents/picture-source'
import { PreviewStatus } from '@/features/documents/document-render'
import {
  showFrame,
  testFrame,
} from '@/features/documents/testing/engine-frames'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useEngineStatus } from '@/features/render-engine/use-render-engine'
import { JobState } from '@/server/jobs/job-types'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { useEngineSurfaceStore } from '@/store/engine-surface-store'
import { useToolRunStore } from '@/store/tool-run-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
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

const FRAME = testFrame('k', { width: 40, height: 20 })

function show(): void {
  renderWithQuery(
    <CanvasBadges>
      <RenderingBadge documentId={DOCUMENT_ID} />
      <AiGeneratingBadge documentId={DOCUMENT_ID} />
    </CanvasBadges>,
  )
}

beforeEach(() => {
  resetStores()
  vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.WebGpu)
  loadDocumentIntoEditor(documentView())
})

describe('what the canvas says about its picture', () => {
  it('says it is rendering while the server’s part of the picture is out of date (decision 5)', () => {
    act(() => {
      useBrowserPictureStore.getState().setEnginePreview(DOCUMENT_ID, {
        status: PreviewStatus.Rendering,
        frame: FRAME,
      })
    })

    show()

    expect(screen.getByRole('status')).toHaveTextContent('Updating…')
  })

  it('says nothing once the picture is up to date, or before there is one', () => {
    show()
    expect(screen.queryByRole('status')).not.toBeInTheDocument()

    act(() => {
      useBrowserPictureStore.getState().setEnginePreview(DOCUMENT_ID, {
        status: PreviewStatus.Ready,
        frame: FRAME,
      })
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('shows a loading icon while an AI step runs, saying the AI is generating (decision 6)', () => {
    show()

    for (const state of [
      'starting',
      JobState.Waiting,
      JobState.Running,
    ] as const) {
      act(() => {
        usePipelineStore.getState().setAiRun(DOCUMENT_ID, {
          jobId: 'j',
          stepId: 's',
          state,
          progress: 0,
        })
      })
      expect(screen.getByRole('status')).toHaveTextContent('Generating…')
    }

    act(() => {
      usePipelineStore.getState().setAiRun(DOCUMENT_ID, {
        jobId: 'j',
        stepId: 's',
        state: JobState.Failed,
        progress: 0,
        error: 'No GPU.',
      })
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})

/** A new frame of the document shown, as each drawing of a stroke hands one over. */
function framePicture(): PictureSource {
  return showFrame(DOCUMENT_ID, testFrame('k', { width: 40, height: 20 }), true)
}

describe('the frame rate badge', () => {
  beforeEach(() => {
    vi.useFakeTimers({
      toFake: ['setInterval', 'clearInterval', 'performance'],
    })
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('says how many pictures the canvas showed in the last second, and what drew them', () => {
    const view = renderWithQuery(<FrameRateBadge picture={framePicture()} />)
    expect(screen.getByRole('status')).toHaveTextContent('1 fps · WebGPU')

    for (let index = 0; index < 3; index++) {
      vi.advanceTimersByTime(100)
      view.rerender(<FrameRateBadge picture={framePicture()} />)
    }
    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(screen.getByRole('status')).toHaveTextContent('4 fps · WebGPU')
  })

  it('counts the frames the engine draws as the store is given them, though React draws nothing again for one (decision 41 of the browser preview to-do)', () => {
    const drawn = vi.fn()
    renderWithQuery(
      <Profiler id="badge" onRender={drawn}>
        <FrameRateBadge picture={framePicture()} />
      </Profiler>,
    )
    const renders = drawn.mock.calls.length

    for (let index = 0; index < 5; index++) {
      vi.advanceTimersByTime(20)
      framePicture()
    }
    expect(drawn).toHaveBeenCalledTimes(renders)

    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(screen.getByRole('status')).toHaveTextContent('6 fps · WebGPU')
  })

  it('counts the frames the engine draws on its own canvas for the document shown, which hand the store no frame (decision 41)', () => {
    renderWithQuery(<FrameRateBadge picture={framePicture()} />)
    const drew = (of: string): void => {
      vi.advanceTimersByTime(20)
      useEngineSurfaceStore.getState().drew({
        of,
        layout: {
          key: 'whole',
          level: 0,
          drawn: { width: 40, height: 20 },
          area: { left: 0, top: 0, width: 40, height: 20 },
        },
        view: undefined,
        keys: new Set(['k']),
      })
    }

    for (let index = 0; index < 4; index++) drew(DOCUMENT_ID)
    drew('another-document')
    act(() => {
      vi.advanceTimersByTime(250)
    })

    expect(screen.getByRole('status')).toHaveTextContent('5 fps · WebGPU')
  })

  it('does not count the same picture shown again', () => {
    const picture = framePicture()
    const view = renderWithQuery(<FrameRateBadge picture={picture} />)
    view.rerender(<FrameRateBadge picture={{ ...picture }} />)
    act(() => {
      vi.advanceTimersByTime(250)
    })
    expect(screen.getByRole('status')).toHaveTextContent('1 fps')
  })

  it('falls to nothing once the canvas stops changing', () => {
    renderWithQuery(<FrameRateBadge picture={framePicture()} />)
    act(() => {
      vi.advanceTimersByTime(1500)
    })
    expect(screen.getByRole('status')).toHaveTextContent('0 fps · WebGPU')
  })

  it('names the WebGL 2 engine, and the server when no engine draws', () => {
    vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.WebGl2)
    const view = renderWithQuery(<FrameRateBadge picture={framePicture()} />)
    expect(screen.getByRole('status')).toHaveTextContent('WebGL 2')

    vi.mocked(useEngineStatus).mockReturnValue(EngineStatus.Server)
    view.rerender(
      <FrameRateBadge
        picture={{ kind: PictureSourceKind.Url, url: '/p.png' }}
      />,
    )
    expect(screen.getByRole('status')).toHaveTextContent('Server')
  })
})

describe('the draw timing badge', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
  })

  afterEach(() => {
    vi.useRealTimers()
    drawTimings.clear()
  })

  it('shows nothing until a draw has been timed', () => {
    renderWithQuery(<DrawTimingBadge />)
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })

  it('says how long each step of the latest draws took on average, in whole milliseconds', () => {
    renderWithQuery(<DrawTimingBadge />)
    act(() => {
      reportDrawTiming({
        [DrawStep.Sizes]: 0.2,
        [DrawStep.Plan]: 2.4,
        [DrawStep.Send]: 18,
        [DrawStep.Check]: 3,
        [DrawStep.Draw]: 4,
        [DrawStep.ReadBack]: 5.6,
        [DrawStep.Show]: 6,
      })
      vi.advanceTimersByTime(250)
    })
    expect(screen.getByRole('status')).toHaveTextContent(
      'sizes 0 · plan 2 · send 18 · check 3 · draw 4 · read back 6 · show 6 ms',
    )
  })
})

describe('the Quick Mask badge (masks decision 13)', () => {
  it("says Quick Mask is on while the mask tools paint the selected pixel layer's selection", () => {
    loadDocumentIntoEditor(documentView())
    const layerId = documentView().pipeline.steps[0]?.id ?? ''
    renderWithQuery(<QuickMaskBadge documentId={DOCUMENT_ID} />)
    expect(screen.queryByText('Quick Mask')).toBeNull()

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, layerId)
      useUiStore.getState().toggleQuickMask(DOCUMENT_ID)
    })

    expect(screen.getByRole('status').textContent).toMatch(/Quick Mask/)
  })

  it('offers to show the mask alone on the canvas whenever a mask is edited, with no tool picked (masks section 6)', () => {
    loadDocumentIntoEditor(documentView())
    const layerId = documentView().pipeline.steps[0]?.id ?? ''
    renderWithQuery(<MaskViewBadge documentId={DOCUMENT_ID} />)
    expect(
      screen.queryByRole('switch', { name: 'Show the mask alone' }),
    ).toBeNull()

    act(() => {
      useUiStore.getState().selectStep(DOCUMENT_ID, layerId)
      useUiStore.getState().toggleQuickMask(DOCUMENT_ID)
    })

    expect(
      screen.getByRole('switch', { name: 'Show the mask alone' }),
    ).toBeVisible()
  })
})

describe('the badge for an AI tool at work', () => {
  it('says what the tool is doing on this document and how far it has got, though the tool is closed', () => {
    renderWithQuery(<AiGeneratingBadge documentId={DOCUMENT_ID} />)
    act(() => {
      useToolRunStore.getState().setRun('fill', {
        documentId: DOCUMENT_ID,
        label: 'Generating',
        fraction: 0.4,
      })
    })
    expect(screen.getByRole('status')).toHaveTextContent('Generating… 40%')
    act(() => {
      useToolRunStore.getState().setRun('fill', undefined)
    })
    expect(screen.queryByRole('status')).not.toBeInTheDocument()
  })
})
