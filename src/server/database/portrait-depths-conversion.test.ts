import { describe, expect, it } from 'vitest'

import { withoutLibraryDepths } from '../../../migrations/portrait-depths-conversion'

const FROM = 'a'.repeat(64)
const SETTINGS = { focus: 1, strength: 50, depthOfField: 0.15 }

function focus(depth?: unknown) {
  return {
    id: 'f',
    kind: 'portrait-focus',
    enabled: true,
    settings: SETTINGS,
    ...(depth === undefined ? {} : { depth }),
  }
}

describe('stored pipelines losing their library depths (AI tools decision 40)', () => {
  it('takes the depth out of a step at any depth of groups, and names the image it used', () => {
    const pipeline = {
      canvas: { width: 1, height: 1, background: 'transparent' },
      steps: [
        focus({ sourceId: 's1', from: FROM }),
        {
          id: 'g',
          kind: 'group',
          enabled: true,
          steps: [focus({ sourceId: 's2', from: FROM })],
        },
      ],
    }
    const { value, sourceIds } = withoutLibraryDepths(pipeline)
    expect(value).toEqual({
      ...pipeline,
      steps: [
        focus(),
        { id: 'g', kind: 'group', enabled: true, steps: [focus()] },
      ],
    })
    expect([...sourceIds]).toEqual(['s1', 's2'])
  })

  it('makes a history patch that set a library depth set none', () => {
    const patch = {
      forward: {
        type: 'set-portrait-depth',
        stepId: 'f',
        depth: { sourceId: 's1', from: FROM },
      },
      inverse: { type: 'set-portrait-depth', stepId: 'f', depth: null },
    }
    expect(withoutLibraryDepths(patch).value).toEqual({
      forward: { type: 'set-portrait-depth', stepId: 'f', depth: null },
      inverse: { type: 'set-portrait-depth', stepId: 'f', depth: null },
    })
  })

  it('leaves a depth kept with the document, and everything else, as it was', () => {
    const kept = focus({ digest: 'd'.repeat(64), from: FROM })
    expect(withoutLibraryDepths(kept)).toEqual({
      value: kept,
      sourceIds: new Set(),
    })
  })
})
