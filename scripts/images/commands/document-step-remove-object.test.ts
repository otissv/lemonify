// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { documentStepRemoveObjectCommand } from './document-step-remove-object.ts'

describe('document step remove-object (AI tools decision 18)', () => {
  it('takes --rect more than once, and an area image', () => {
    const parsed = documentStepRemoveObjectCommand.parse([
      'doc-1',
      'layer-1',
      '--rect',
      '1,2,3,4',
      '--rect',
      '5,6,7,8',
      '--area',
      'area.png',
    ])
    if (parsed.kind !== 'run') throw new Error('Expected a command to run.')
    expect(parsed.options).toMatchObject({
      documentId: 'doc-1',
      layerId: 'layer-1',
      rect: ['1,2,3,4', '5,6,7,8'],
      area: 'area.png',
    })
  })
})
