import { describe, expect, it } from 'vitest'

import { ActivityAction, Through } from '@/features/activity/activity'
import type { ActivityEvent } from '@/features/activity/activity'
import {
  describeActivity,
  describeThrough,
} from '@/features/activity/describe-activity'

const KEY = { id: '1', name: 'Backup', access: 'full' } as const

describe('what was done, in words', () => {
  it.each<[ActivityEvent, string]>([
    [{ action: ActivityAction.SignedIn }, 'Signed in'],
    [
      { action: ActivityAction.ApiKeyMade, ...KEY },
      'Made the API key Backup, with full access',
    ],
    [
      { action: ActivityAction.ApiKeyCancelled, ...KEY },
      'Cancelled the API key Backup',
    ],
    [
      { action: ActivityAction.AgentApproved, ...KEY, access: 'read' },
      'Approved the agent Backup, to read only',
    ],
    [
      { action: ActivityAction.AgentRemoved, ...KEY },
      'Removed the agent Backup',
    ],
    [
      { action: ActivityAction.Deleted, kind: 'image', count: 1200, ids: [] },
      'Deleted 1,200 images',
    ],
    [
      { action: ActivityAction.Deleted, kind: 'lut', count: 2, ids: [] },
      'Deleted 2 LUTs',
    ],
    [
      { action: ActivityAction.WebhookMade, id: '1', name: 'https://a.test' },
      'Made the webhook https://a.test',
    ],
    [
      {
        action: ActivityAction.WebhookRemoved,
        id: '1',
        name: 'https://a.test',
      },
      'Removed the webhook https://a.test',
    ],
  ])('says %j', (event, words) => {
    expect(describeActivity(event)).toBe(words)
  })

  it('says what it was done through', () => {
    const by = { id: '1', name: 'Helper' }
    expect(describeThrough({ through: Through.Website, by: null })).toBe(
      'on the website',
    )
    expect(describeThrough({ through: Through.CommandLine, by: null })).toBe(
      'on the command line',
    )
    expect(describeThrough({ through: Through.ApiKey, by })).toBe(
      'with the API key Helper',
    )
    expect(describeThrough({ through: Through.Agent, by })).toBe(
      'by the agent Helper',
    )
  })
})
