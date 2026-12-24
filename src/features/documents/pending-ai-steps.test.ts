import { beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import { AiToolId } from '@/features/ai/ai-tools'
import { getDrawingPart } from '@/features/documents/documents-client'
import { nextPendingAiStep } from '@/features/documents/pending-ai-steps'
import { createAiStep } from '@/features/pipeline/pipeline'
import type {
  PlanInputQuery,
  PlanInputs,
} from '@/features/pipeline/plan/plan-inputs'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'
import { resetStores } from '@/store/reset-stores'
import {
  DOCUMENT_ID,
  documentView,
  loadDocumentIntoEditor,
} from '@/test/document-fixtures'

vi.mock('@/features/documents/documents-client', () => ({
  getDrawing: vi.fn(),
  getDrawingPart: vi.fn(),
}))

const SETTINGS = { model: 'm', scale: 4, iterations: 1, tta: false } as const
const FIRST = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
const SECOND = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })

let made = 0
let client = createQueryClient()

function answer(query: PlanInputQuery): PlanInputs {
  const inputs = emptyPlanInputs()
  if (query.kind === 'ai-result') {
    inputs.aiResults[query.key] = made > 0
    return inputs
  }
  if (query.kind === 'image') {
    inputs.images[query.id] = {
      contentHash: 'a'.repeat(64),
      width: 10,
      height: 10,
    }
  }
  return inputs
}

beforeEach(() => {
  resetStores()
  made = 0
  client = createQueryClient()
  vi.mocked(getDrawingPart).mockReset()
  vi.mocked(getDrawingPart).mockImplementation(async (query) => answer(query))
})

describe('the next AI step to run, as the browser plans the saved document', () => {
  it('is the first enabled AI step with no result', async () => {
    loadDocumentIntoEditor(documentView([FIRST, SECOND]))

    expect(await nextPendingAiStep(client, DOCUMENT_ID)).toBe(FIRST.id)
  })

  it('asks the server again whether results exist, so a step that just ran is not run again', async () => {
    loadDocumentIntoEditor(documentView([FIRST]))
    expect(await nextPendingAiStep(client, DOCUMENT_ID)).toBe(FIRST.id)

    made = 1

    expect(await nextPendingAiStep(client, DOCUMENT_ID)).toBeUndefined()
  })

  it('is nothing for a document that is not open', async () => {
    expect(await nextPendingAiStep(client, DOCUMENT_ID)).toBeUndefined()
  })
})
