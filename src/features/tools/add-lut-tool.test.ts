import { describe, expect, it, vi } from 'vitest'

import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { actionById } from '@/features/keybindings/actions'
import { addStepAfter } from '@/features/pipeline/pipeline-actions'
import { addTool } from '@/features/tools/add-tool'
import { searchTools, toolGroups } from '@/features/tools/tool-catalogue'
import { newWorkflowStep } from '@/features/workflows/new-workflow-step'

vi.mock('@/features/pipeline/pipeline-actions', () => ({
  addStepAfter: vi.fn(),
}))

const NO_CATALOGUES: AiCatalogues = []

describe('adding a LUT step (LUT decision 5)', () => {
  it('is listed with the colour tools and found by name', () => {
    expect(searchTools(toolGroups([]), 'lut')).toEqual([
      {
        label: 'Colour',
        tools: [{ kind: 'lut', value: 'lut', label: 'LUT' }],
      },
    ])
  })

  it('is in the Edit menu', () => {
    expect(actionById('tool.lut.lut')?.label).toBe('Add LUT')
  })

  it('adds a step with no LUT chosen yet, to a document and to a workflow', () => {
    addTool('doc', { kind: 'lut', value: 'lut' }, NO_CATALOGUES)

    expect(addStepAfter).toHaveBeenCalledWith(
      'doc',
      expect.objectContaining({ kind: 'lut', input: 'srgb' }),
      undefined,
    )
    expect(
      newWorkflowStep({ kind: 'lut', value: 'lut' }, NO_CATALOGUES),
    ).toMatchObject({ step: { kind: 'lut', input: 'srgb' } })
  })
})
