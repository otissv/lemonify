// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { describe, expect, it } from 'vitest'

import { inRequest, withTab } from '../http/request-scope.ts'
import { RecordingPublisher } from '../testing/fakes.ts'
import { TabPublisher } from './tab-publisher.ts'

const TAB = randomUUID()
const RECIPE = {
  type: 'recipe.updated',
  lutId: 'lut-1',
  revision: 2,
  updatedAt: '2026-01-01T00:00:00.000Z',
} as const

describe('TabPublisher', () => {
  it('says which tab changed a list or a run, so that tab can pass over it', () => {
    const inner = new RecordingPublisher()
    const publisher = new TabPublisher(inner)
    inRequest(() =>
      withTab(TAB, () => {
        publisher.publish('ann', { type: 'documents.changed' })
        publisher.publish('ann', { type: 'workflows.changed' })
        publisher.publish('ann', { type: 'run.changed', runId: 'run-1' })
        publisher.publish('ann', { type: 'sources.changed' })
        publisher.publish('ann', RECIPE)
      }),
    )
    expect(inner.eventsFor('ann')).toEqual([
      { type: 'documents.changed', tab: TAB },
      { type: 'workflows.changed', tab: TAB },
      { type: 'run.changed', runId: 'run-1', tab: TAB },
      { type: 'sources.changed', tab: TAB },
      { ...RECIPE, tab: TAB },
    ])
  })

  it('leaves out the tab when none asked, as for a script or a Job', () => {
    const inner = new RecordingPublisher()
    new TabPublisher(inner).publish('ann', { type: 'documents.changed' })
    expect(inner.eventsFor('ann')).toEqual([{ type: 'documents.changed' }])
  })
})
