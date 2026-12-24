// @vitest-environment node
import { afterEach, beforeEach, expect, it } from 'vitest'

import {
  DeliveryState,
  WebhookEvent,
  webhookMessageSchema,
} from '@/features/webhooks/webhook'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { createWorkflow } from '@/features/workflows/workflow'

import { FakeWebhookPost } from '../testing/fakes.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'
import { signatureOf } from './webhook-secret.ts'

let post: FakeWebhookPost
let t: TestApp

beforeEach(async () => {
  post = new FakeWebhookPost()
  t = await createTestApp({}, { webhookPost: post })
})

afterEach(() => t.close())

it('tells an app that a run ended, signed with the secret it was given', async () => {
  const { app, ann } = t
  const webhook = await app.webhooks.create(ann, {
    url: 'https://app.example/hooks',
    events: [WebhookEvent.RunFinished],
  })
  const image = await t.uploadImage(ann)
  const { pipeline, output, canvasSize } = createWorkflow('Flip')
  const workflow = await app.workflows.create(ann, 'Flip', {
    pipeline: {
      ...pipeline,
      steps: [...pipeline.steps, createSharpStep('flip')],
    },
    output,
    canvasSize,
    inputs: [image.id],
  })
  const run = await app.workflows.run(ann, workflow.id)
  await app.startBackground()

  await expect.poll(() => post.sent.length, { timeout: 15_000 }).toBe(1)
  const [sent] = post.sent
  if (sent === undefined) throw new Error('Nothing was sent.')
  expect(webhookMessageSchema.parse(JSON.parse(sent.body))).toMatchObject({
    type: 'run.finished',
    data: { id: run.id, workflowId: workflow.id, state: 'done' },
  })
  expect(sent.headers['webhook-signature']).toBe(
    signatureOf(webhook.secret, {
      id: sent.headers['webhook-id'] ?? '',
      timestamp: Number(sent.headers['webhook-timestamp']),
      body: sent.body,
    }),
  )
  await expect
    .poll(async () => (await app.webhooks.deliveries(ann, webhook.id)).items)
    .toMatchObject([{ state: DeliveryState.Delivered, subjectId: run.id }])
}, 30_000)
