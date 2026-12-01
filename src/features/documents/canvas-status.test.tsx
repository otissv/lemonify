import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  AiGeneratingBadge,
  CanvasBadges,
  RenderingBadge,
} from '@/features/documents/canvas-status'
import { PreviewStatus } from '@/features/documents/document-render'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useEngineStatus } from '@/features/render-engine/use-render-engine'
import { JobState } from '@/server/jobs/job-types'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/render-engine/use-render-engine', async (original) => ({
  ...(await original<
    typeof import('@/features/render-engine/use-render-engine')
  >()),
  useEngineStatus: vi.fn(),
}))

const FRAME = {
  key: 'k',
  bitmap: {
    width: 4,
    height: 2,
    close: () => undefined,
  } as unknown as ImageBitmap,
  size: { width: 40, height: 20 },
}

function show(): void {
  render(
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

    expect(screen.getByRole('status')).toHaveTextContent('Rendering…')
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
      expect(screen.getByRole('status')).toHaveTextContent(
        'The AI is generating…',
      )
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
