import { act } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { DocumentPage } from '@/features/documents/document-page'
import type { Stroke } from '@/features/painting/stroke'
import { EngineStatus } from '@/features/render-engine/engine-kind'
import { useBrowserPictureStore } from '@/store/browser-picture-store'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'
import { LiveStrokeOn } from '@/features/pipeline/plan/live-stroke'
import { renderWithQuery } from '@/test/render-with-query'

const drawn = vi.hoisted(() => ({ view: 0, tools: 0, toolbar: 0 }))

vi.mock('@/features/render-engine/use-render-engine', async (original) => ({
  ...(await original<
    typeof import('@/features/render-engine/use-render-engine')
  >()),
  useRenderEngine: () => EngineStatus.WebGl2,
}))
vi.mock('@/features/documents/document-view', () => ({
  DocumentView: () => {
    drawn.view += 1
    return null
  },
}))
vi.mock('@/features/tools/tools-panel', () => ({
  ToolsPanel: () => {
    drawn.tools += 1
    return null
  },
}))
vi.mock('@/features/layer-tools/document-layer-toolbar', () => ({
  DocumentLayerToolbar: () => {
    drawn.toolbar += 1
    return null
  },
}))
vi.mock('@/features/keybindings/key-bindings', () => ({
  KeyBindings: () => null,
}))
vi.mock('@/features/documents/document-notices', () => ({
  DocumentNotices: () => null,
}))

const STROKE: Stroke = {
  tool: 'paint',
  id: '00000000-0000-4000-8000-000000000001',
  colour: '#ff0000',
  brush: { size: 6, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [
    [10, 10, 1],
    [30, 20, 1],
  ],
  clip: [
    [0, 0],
    [40, 0],
    [40, 30],
    [0, 30],
  ],
}

beforeEach(() => {
  resetStores()
  loadDocumentIntoEditor(documentView())
  drawn.view = 0
  drawn.tools = 0
  drawn.toolbar = 0
})

describe('the page of a document', () => {
  it('draws no part of itself again when the stroke being drawn changes: only the canvas shows it', () => {
    renderWithQuery(
      <DocumentPage id={DOCUMENT_ID} tools={[]} catalogues={[]} />,
    )
    const before = { ...drawn }
    expect(before.tools).toBeGreaterThan(0)

    for (let revision = 1; revision <= 3; revision += 1) {
      act(() => {
        useBrowserPictureStore.getState().setLiveStrokes(DOCUMENT_ID, [
          {
            stepId: 'step-1',
            on: LiveStrokeOn.Layer,
            stroke: STROKE,
            revision,
          },
        ])
      })
    }

    expect(drawn).toEqual(before)
  })
})
