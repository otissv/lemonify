// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { DeliveryState } from '../../src/features/webhooks/webhook.ts'
import type {
  DeliveryView,
  MadeWebhook,
} from '../../src/features/webhooks/webhook.ts'
import {
  webhookCreateCommand,
  webhookDeliveriesCommand,
} from './commands/webhook.ts'
import { cli, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

/** An address on the internet, so no name has to be looked up; nothing is sent to it, as no worker runs. */
const ADDRESS = 'https://93.184.216.34/hooks'

describe('webhooks on the command line', () => {
  it('are made with the secret shown once, listed, tried and removed', async () => {
    const { webhook } = await cli<{ webhook: MadeWebhook }>(
      'webhook',
      'create',
      ADDRESS,
    )
    const { secret, ...listed } = webhook
    expect(secret).toMatch(/^whsec_/)
    expect(listed).toMatchObject({
      url: ADDRESS,
      events: ['job.finished', 'run.finished'],
      turnedOffAt: null,
    })
    expect(await cli('webhook', 'list')).toEqual({ webhooks: [listed] })

    const { delivery } = await cli<{ delivery: DeliveryView }>(
      'webhook',
      'test',
      webhook.id,
    )
    expect(delivery).toMatchObject({ type: 'webhook.test', state: 'waiting' })
    expect(await cli('webhook', 'deliveries', webhook.id)).toEqual({
      deliveries: [delivery],
      next: null,
      previous: null,
    })
    expect(await cli('webhook', 'turn-on', webhook.id)).toEqual({
      webhook: listed,
    })

    expect(await cli('webhook', 'remove', webhook.id)).toEqual({
      removed: webhook.id,
    })
    await expect(cli('webhook', 'test', webhook.id)).rejects.toMatchObject({
      code: 'not_found',
    })
  })

  it('are told only what was asked for', async () => {
    const { webhook } = await cli<{ webhook: MadeWebhook }>(
      'webhook',
      'create',
      ADDRESS,
      '--event',
      'run.finished',
    )
    expect(webhook.events).toEqual(['run.finished'])
    await expect(
      cli('webhook', 'create', ADDRESS, '--event', 'nothing'),
    ).rejects.toThrow('Choose from job.finished and run.finished.')
  })

  it.each(['http://93.184.216.34/', 'https://127.0.0.1/', 'https://[::1]/'])(
    'are refused for %s',
    async (address) => {
      await expect(cli('webhook', 'create', address)).rejects.toMatchObject({
        field: 'url',
      })
    },
  )
})

describe('what is printed', () => {
  const webhook = {
    id: 'w1',
    url: ADDRESS,
    events: [],
    createdAt: '2026-01-01T00:00:00.000Z',
    lastDeliveredAt: null,
    turnedOffAt: null,
    secret: 'whsec_abc',
  }

  it('has the secret first, and that it cannot be shown again', () => {
    const text = webhookCreateCommand.format({ webhook })
    expect(text.split('\n')[0]).toBe('whsec_abc')
    expect(text).toContain('cannot be shown again')
  })

  it('says why a message was not taken', () => {
    const text = webhookDeliveriesCommand.format({
      deliveries: [
        {
          id: 'd1',
          type: 'webhook.test',
          subjectId: null,
          state: DeliveryState.Failed,
          attempts: 8,
          createdAt: '2026-01-01T00:00:00.000Z',
          nextAttemptAt: null,
          problem: 'It answered 500.',
          finishedAt: '2026-01-02T00:00:00.000Z',
        },
      ],
      next: null,
      previous: null,
    })
    expect(text).toContain('failed  sent 8×  It answered 500.')
  })
})
