import { act, render, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import { usePipelineStore } from '@/store/pipeline-store'
import { drawWithServerPreviews } from '@/test/server-previews'

import { isPixelLayer } from '@/features/pipeline/layer-kinds'
import { useClickSelectStore } from '@/store/click-select-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { ClickSelectLayer } from './click-select-layer'

const VIEW = documentView()
const FIRST = VIEW.pipeline.steps[0]
if (FIRST === undefined || !isPixelLayer(FIRST))
  throw new Error('The fixture has no pixel layer.')
const LAYER = FIRST

function surface(): HTMLElement | null {
  return screen.queryByRole('application', {
    name: 'Click to select on the layer',
  })
}

describe('where Click to select is drawn on the canvas', () => {
  beforeEach(() => {
    drawWithServerPreviews()
    resetStores()
    loadDocumentIntoEditor(VIEW)
    useUiStore.getState().setViewFrame(DOCUMENT_ID, {
      viewWidth: 100,
      viewHeight: 100,
      pictureWidth: 10,
      pictureHeight: 10,
      pixelRatio: 1,
    })
    usePipelineStore.getState().setPreview(DOCUMENT_ID, {
      status: PreviewStatus.Ready,
      key: 'k',
      size: { width: 10, height: 10 },
      pendingStepIds: [],
      waitingLayerIds: [],
      outOfDateDepthIds: [],
      problems: [],
    })
  })

  it('shows its controls on the canvas only while it is open on the document', () => {
    render(<ClickSelectLayer documentId={DOCUMENT_ID} />)
    expect(surface()).toBeNull()
    act(() =>
      useClickSelectStore.getState().start(DOCUMENT_ID, LAYER.id, LAYER.id),
    )
    expect(surface()).not.toBeNull()
    act(() => useClickSelectStore.getState().stop(DOCUMENT_ID))
    expect(surface()).toBeNull()
  })

  it('stays out of the way while the original picture is shown, or the layer is gone', () => {
    render(<ClickSelectLayer documentId={DOCUMENT_ID} />)
    act(() => {
      useClickSelectStore.getState().start(DOCUMENT_ID, LAYER.id, 'gone')
    })
    expect(surface()).toBeNull()
    act(() => {
      useClickSelectStore.getState().start(DOCUMENT_ID, LAYER.id, LAYER.id)
      useUiStore.setState({ showOriginal: { [DOCUMENT_ID]: true } })
    })
    expect(surface()).toBeNull()
  })
})
