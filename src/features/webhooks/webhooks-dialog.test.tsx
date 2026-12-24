import { screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { act } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import {
  DeliveryState,
  TEST_EVENT,
  WebhookEvent,
} from '@/features/webhooks/webhook'
import type { DeliveryView, WebhookView } from '@/features/webhooks/webhook'
import {
  createWebhook,
  listDeliveries,
  listWebhooks,
  removeWebhook,
  testWebhook,
  turnOnWebhook,
} from '@/features/webhooks/webhooks-client'
import { WebhooksDialog } from '@/features/webhooks/webhooks-dialog'
import { resetStores } from '@/store/reset-stores'
import { useUiStore } from '@/store/ui-store'
import { renderWithQuery } from '@/test/render-with-query'

vi.mock('@/features/webhooks/webhooks-client', () => ({
  createWebhook: vi.fn(),
  listDeliveries: vi.fn(),
  listWebhooks: vi.fn(),
  removeWebhook: vi.fn(),
  testWebhook: vi.fn(),
  turnOnWebhook: vi.fn(),
}))

const list = vi.mocked(listWebhooks)
const create = vi.mocked(createWebhook)
const remove = vi.mocked(removeWebhook)
const turnOn = vi.mocked(turnOnWebhook)
const sendTest = vi.mocked(testWebhook)
const deliveries = vi.mocked(listDeliveries)

const SECRET = 'whsec_abcdef'
const URL_KEPT = 'https://app.example/hooks'
const KEPT: WebhookView = {
  id: 'w1',
  url: URL_KEPT,
  events: [WebhookEvent.RunFinished],
  createdAt: '2026-01-01T00:00:00.000Z',
  lastDeliveredAt: null,
  turnedOffAt: null,
}
const OFF: WebhookView = { ...KEPT, turnedOffAt: '2026-01-02T00:00:00.000Z' }
const TEST_MESSAGE: DeliveryView = {
  id: 'd1',
  type: TEST_EVENT,
  subjectId: null,
  state: DeliveryState.Waiting,
  attempts: 0,
  createdAt: '2026-01-01T00:00:00.000Z',
  nextAttemptAt: '2026-01-01T00:00:00.000Z',
  problem: null,
  finishedAt: null,
}

function open() {
  const rendered = renderWithQuery(<WebhooksDialog />)
  act(() => {
    useUiStore.getState().setWebhooksOpen(true)
  })
  return rendered
}

async function makeOne(address = 'https://other.example/'): Promise<void> {
  await userEvent.type(await screen.findByLabelText('Address'), address)
  await userEvent.click(screen.getByRole('button', { name: 'Make webhook' }))
}

function press(name: string): Promise<void> {
  return userEvent.click(screen.getByRole('button', { name }))
}

beforeEach(() => {
  resetStores()
  vi.resetAllMocks()
  list.mockResolvedValue([KEPT])
  deliveries.mockResolvedValue({ items: [], next: null, previous: null })
})

describe('making a webhook', () => {
  it('asks to be told of everything unless told otherwise', async () => {
    create.mockResolvedValue({ ...KEPT, id: 'w2', secret: SECRET })
    open()
    await makeOne()
    expect(create).toHaveBeenCalledWith({
      url: 'https://other.example/',
      events: ['job.finished', 'run.finished'],
    })
  })

  it('leaves out what was not chosen', async () => {
    create.mockResolvedValue({ ...KEPT, id: 'w2', secret: SECRET })
    open()
    await userEvent.click(
      await screen.findByRole('checkbox', {
        name: 'An export or AI step ends',
      }),
    )
    await makeOne()
    expect(create).toHaveBeenCalledWith(
      expect.objectContaining({ events: ['run.finished'] }),
    )
  })

  it('shows the secret once, stays open until the person is done, and has forgotten it afterwards', async () => {
    create.mockResolvedValue({ ...KEPT, id: 'w2', secret: SECRET })
    const { queryClient } = open()
    await screen.findByRole('listitem')
    await makeOne()
    const secret = await screen.findByLabelText(
      'What its messages are signed with',
    )
    expect(secret).toHaveValue(SECRET)
    expect(secret).toHaveFocus()
    expect(screen.getAllByRole('listitem')).toHaveLength(2)
    await userEvent.keyboard('{Escape}')
    expect(useUiStore.getState().webhooksOpen).toBe(true)
    await press('Done')
    expect(screen.queryByDisplayValue(SECRET)).not.toBeInTheDocument()
    await waitFor(() => {
      const kept = [
        ...queryClient.getMutationCache().getAll(),
        ...queryClient.getQueryCache().getAll(),
      ]
      expect(JSON.stringify(kept.map(({ state }) => state))).not.toContain(
        SECRET,
      )
    })
  })

  it('says why an address was refused and keeps what was typed', async () => {
    create.mockRejectedValue(
      new Error('Its address is not on the public internet.'),
    )
    open()
    await makeOne('https://10.0.0.1/')
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'not on the public internet',
    )
    expect(screen.getByLabelText('Address')).toHaveValue('https://10.0.0.1/')
  })
})

describe('a webhook', () => {
  it('has a test sent, and shows its messages with what became of them', async () => {
    sendTest.mockResolvedValue(TEST_MESSAGE)
    deliveries.mockResolvedValue({
      items: [TEST_MESSAGE],
      next: null,
      previous: null,
    })
    open()
    await screen.findByRole('listitem', { name: URL_KEPT })
    await press('Send a test')
    expect(sendTest).toHaveBeenCalledWith('w1')
    const messages = await screen.findByRole('region', { name: 'Messages' })
    expect(await within(messages).findByText('Being sent')).toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Messages' })).toHaveAttribute(
      'aria-expanded',
      'true',
    )
    await press('Messages')
    expect(messages).not.toBeInTheDocument()
  })

  it('that is off is turned on at once, and is off again when that is refused', async () => {
    list.mockResolvedValue([OFF])
    let refuse = (_error: Error): void => {}
    turnOn.mockReturnValue(
      new Promise((_resolve, reject) => {
        refuse = reject
      }),
    )
    open()
    await screen.findByRole('listitem', { name: URL_KEPT })
    expect(screen.queryByRole('button', { name: 'Send a test' })).toBeNull()
    await press('Turn on')
    expect(turnOn).toHaveBeenCalledWith('w1')
    expect(
      await screen.findByRole('button', { name: 'Send a test' }),
    ).toBeInTheDocument()
    refuse(new Error('The server is busy.'))
    expect(await screen.findByRole('alert')).toHaveTextContent('busy')
    expect(
      await screen.findByRole('button', { name: 'Turn on' }),
    ).toBeInTheDocument()
  })

  it('is removed after asking', async () => {
    remove.mockResolvedValue(undefined)
    open()
    await screen.findByRole('listitem', { name: URL_KEPT })
    await press('Remove')
    await press('Keep it')
    expect(remove).not.toHaveBeenCalled()
    await press('Remove')
    await press('Remove webhook')
    expect(remove).toHaveBeenCalledWith('w1')
    expect(await screen.findByText('You have no webhooks.')).toBeInTheDocument()
  })

  it('comes back when it could not be removed', async () => {
    remove.mockRejectedValue(new Error('The server is busy.'))
    open()
    await screen.findByRole('listitem', { name: URL_KEPT })
    await press('Remove')
    await press('Remove webhook')
    expect(await screen.findByRole('alert')).toHaveTextContent('busy')
    expect(
      await screen.findByRole('listitem', { name: URL_KEPT }),
    ).toBeInTheDocument()
  })
})

it('says when the webhooks could not be loaded', async () => {
  list.mockRejectedValue(new Error('down'))
  open()
  expect(await screen.findByRole('alert')).toHaveTextContent('down')
})
