// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  ActivityAction,
  Through,
} from '../../src/features/activity/activity.ts'
import type { ActivityView } from '../../src/features/activity/activity.ts'
import type { MadeApiKey } from '../../src/features/api-keys/api-key.ts'
import { activityListCommand } from './commands/activity.ts'
import { cli, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

type Listed = { activity: ActivityView[]; next: string | null }

describe('what was done on the command line', () => {
  it('is listed, newest first, a page at a time', async () => {
    expect(await cli('activity', 'list')).toMatchObject({ activity: [] })
    const { key } = await cli<{ key: MadeApiKey }>('api-key', 'create', 'Sync')
    await cli('api-key', 'cancel', key.id)

    const first = await cli<Listed>('activity', 'list', '--limit', '1')
    expect(first.activity).toEqual([
      {
        id: expect.any(String),
        at: expect.any(String),
        event: {
          action: 'api-key-cancelled',
          id: key.id,
          name: 'Sync',
          access: 'read',
        },
        through: 'command-line',
        by: null,
        requestId: null,
      },
    ])
    expect(first.next).not.toBeNull()
    const second = await cli<Listed>(
      'activity',
      'list',
      '--after',
      first.next ?? '',
    )
    expect(second.activity.map(({ event }) => event.action)).toEqual([
      'api-key-made',
    ])
    expect(second.next).toBeNull()
  })

  it('is printed a line each, with how to see the next page', () => {
    const text = activityListCommand.format({
      activity: [
        {
          id: 'a1',
          at: '2026-01-01T00:00:00.000Z',
          event: { action: ActivityAction.SignedIn },
          through: Through.Website,
          by: null,
          requestId: 'r1',
        },
      ],
      next: 'cursor',
      previous: null,
    })
    expect(text).toMatch(/^2026-01-01T00:00:00.000Z {2}Signed in/)
    expect(text).toContain('--after cursor')
  })
})
