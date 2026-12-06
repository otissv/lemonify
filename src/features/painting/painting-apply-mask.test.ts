import { beforeEach, describe, expect, it, vi } from 'vitest'

import { planInputCache } from '@/features/documents/browser-plan-inputs'
import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { applyEdit } from '@/features/pipeline/pipeline-sync'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

import { applyMask } from './painting-actions'

vi.mock('@/features/pipeline/pipeline-sync', () => ({
  applyEdit: vi.fn().mockResolvedValue(undefined),
}))

vi.mock('@/features/documents/browser-plan-inputs', () => ({
  planInputCache: {
    addStroke: vi.fn().mockResolvedValue(undefined),
    painting: vi.fn().mockResolvedValue(undefined),
  },
}))

const SHAPED: Mask = {
  density: 100,
  steps: [
    {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: { kind: 'rectangle', from: [0, 0], to: [5, 5] },
    },
  ],
}

describe('Apply mask on the website (masks decisions 13 and 15)', () => {
  beforeEach(() => {
    resetStores()
    vi.mocked(applyEdit).mockClear()
    vi.mocked(planInputCache.addStroke).mockClear()
  })

  it('adds the stroke the server will make to the painting the browser plans from, then sends one change', async () => {
    const layer = { ...createPixelLayerStep(), mask: asStepMask(SHAPED) }
    loadDocumentIntoEditor(documentView([layer]))

    await applyMask(DOCUMENT_ID, layer.id)

    const [parent, stroke] =
      vi.mocked(planInputCache.addStroke).mock.calls[0] ?? []
    expect(parent).toBeUndefined()
    expect(stroke).toMatchObject({ tool: 'clear', mask: { mask: SHAPED } })
    expect(applyEdit).toHaveBeenCalledWith(DOCUMENT_ID, {
      type: 'apply-mask',
      stepId: layer.id,
      strokeId: stroke?.id,
    })
  })

  it('does nothing on a layer with no mask', async () => {
    const layer = createPixelLayerStep()
    loadDocumentIntoEditor(documentView([layer]))

    await applyMask(DOCUMENT_ID, layer.id)

    expect(applyEdit).not.toHaveBeenCalled()
  })
})
