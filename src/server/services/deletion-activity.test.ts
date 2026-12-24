// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { RecordingActivity } from '../testing/fakes.ts'
import { recordDeletion } from './deletion-activity.ts'

const ids = (count: number): string[] =>
  Array.from({ length: count }, (_, index) => `id-${index}`)

describe('things deleted together', () => {
  it('are kept by kind, with how many and which', async () => {
    const activity = new RecordingActivity()
    await recordDeletion(activity, 'ann', 'lut', ids(2))
    expect(activity.recorded).toEqual([
      {
        userId: 'ann',
        event: {
          action: 'deleted',
          kind: 'lut',
          count: 2,
          ids: ['id-0', 'id-1'],
        },
      },
    ])
  })

  it('are all counted, though only the first 100 are named', async () => {
    const activity = new RecordingActivity()
    await recordDeletion(activity, 'ann', 'image', ids(250))
    expect(activity.recorded[0]?.event).toMatchObject({
      count: 250,
      ids: ids(100),
    })
  })

  it('are not kept when it was one or none', async () => {
    const activity = new RecordingActivity()
    await recordDeletion(activity, 'ann', 'image', [])
    await recordDeletion(activity, 'ann', 'image', ids(1))
    expect(activity.recorded).toEqual([])
  })
})
