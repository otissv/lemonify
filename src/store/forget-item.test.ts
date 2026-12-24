import { beforeEach, describe, expect, it } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import type { Stroke } from '@/features/painting/stroke'
import { addStroke } from '@/features/documents/drawing-queries'
import { forgetItem } from '@/store/forget-item'
import { usePipelineStore } from '@/store/pipeline-store'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import {
  givePreview,
  giveThumbnails,
  giveTiles,
} from '@/test/server-picture-fixtures'
import { documentView } from '@/test/document-fixtures'
import { workflowView } from '@/test/workflow-fixtures'

const STROKE: Stroke = {
  id: 'stroke',
  tool: 'eraser',
  brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 10 },
  points: [[1, 1, 1]],
  clip: [
    [0, 0],
    [10, 0],
    [10, 10],
    [0, 10],
  ],
}

beforeEach(() => {
  resetStores()
})

describe('forgetItem', () => {
  it('leaves no store holding anything for a deleted workflow, and keeps the others', () => {
    usePipelineStore.getState().confirmWorkflow(workflowView('w1'), true)
    usePipelineStore.getState().confirmDocument(documentView([], 'd1'), true)
    useUiStore.getState().selectStep('w1', 's')
    useUiStore.getState().visitItem({ id: 'w1', kind: 'workflow' })

    forgetItem(createQueryClient(), 'w1')

    expect(usePipelineStore.getState().sessions.w1).toBeUndefined()
    expect(useUiStore.getState().selectedSteps.w1).toBeUndefined()
    expect(useUiStore.getState().visitTrail).toEqual([])
    expect(usePipelineStore.getState().sessions.d1).toBeDefined()
  })

  it('drops the pictures and paintings of a deleted document, and keeps those of the others', async () => {
    const client = createQueryClient()
    for (const id of ['d1', 'd2']) {
      givePreview(client, id)
      giveThumbnails(client, id, [{ stepId: 's', key: 'k' }])
      giveTiles(client, id, {
        throughStepId: 's',
        key: 'k',
        size: { width: 1, height: 1 },
      })
      await addStroke(client, id, undefined, { ...STROKE, id: `stroke-${id}` })
    }

    forgetItem(client, 'd1')

    const kept = client.getQueryCache().getAll()
    const keys = kept.map(({ queryKey }) => queryKey.at(-1)).sort()
    expect(keys).toEqual(['d2', 'd2', 'd2', 'd2', 'stroke-d2'])
  })
})
