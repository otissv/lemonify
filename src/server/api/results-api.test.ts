// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import type { Page } from '@/features/lists/list-query'
import type { ResultView } from '@/features/results/result'

import { ResultKind } from '../dao/result-dao.ts'
import type { ResultRecord } from '../dao/result-dao.ts'
import type { Actor } from '../domain/actor.ts'
import { ApiHarness } from '../testing/api-harness.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const MISSING = { status: 404, code: 'not_found' }

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered, { resultByteLimit: 1000 })
})

afterAll(() => {
  expect(harness.api.untried(apiContract.results)).toEqual([])
})

/** Keeps a result made `minute` minutes into the year. */
async function kept(
  id: string,
  minute: number,
  own: Partial<ResultRecord> = {},
): Promise<void> {
  await harness.results.insert({
    id,
    ownerId: ANN.userId,
    kind: ResultKind.Export,
    key: `key-${id}`,
    documentId: 'd1',
    stepId: null,
    workflowRunId: null,
    fileName: `${id}.webp`,
    mediaType: 'image/webp',
    bytes: 100,
    createdAt: `2026-01-01T00:${String(minute).padStart(2, '0')}:00.000Z`,
    ...own,
  })
  harness.resultFiles.files.set(`key-${id}`, `picture ${id}`)
}

async function listed(query = ''): Promise<Page<ResultView>> {
  const response = await harness.send('GET', `/results${query}`)
  expect(response.status).toBe(200)
  return response.json()
}

const idsOf = ({ items }: Page<ResultView>): string[] =>
  items.map(({ id }) => id)

async function refusal(
  method: string,
  address: string,
): Promise<{ status: number; code: string }> {
  const response = await harness.send(method, address)
  const { code } = await response.json()
  return { status: response.status, code }
}

describe('the list of results', () => {
  it('gives a page of the person’s own, newest first, and the pages beside it', async () => {
    await kept('a', 1)
    await kept('b', 2)
    await kept('c', 3)
    await kept('theirs', 4, { ownerId: BOB.userId })

    const first = await listed('?limit=2')
    expect(idsOf(first)).toEqual(['c', 'b'])
    expect(first.previous).toBeNull()
    expect(first.items[0]).not.toHaveProperty('key')
    expect(first.items[0]).not.toHaveProperty('ownerId')
    const second = await listed(`?limit=2&after=${first.next}`)
    expect(idsOf(second)).toEqual(['a'])
    expect(second.next).toBeNull()
    expect(await listed(`?limit=2&before=${second.previous}`)).toEqual(first)
    expect(idsOf(await listed('?sort=oldest'))).toEqual(['a', 'b', 'c'])
  })

  it('keeps to one kind, document or run', async () => {
    await kept('export', 1)
    await kept('step', 2, { kind: ResultKind.AiStep, documentId: 'd2' })
    await kept('run', 3, {
      kind: ResultKind.RunItem,
      documentId: null,
      workflowRunId: 'r1',
    })
    expect(idsOf(await listed('?kind=ai-step'))).toEqual(['step'])
    expect(idsOf(await listed('?documentId=d1'))).toEqual(['export'])
    expect(idsOf(await listed('?runId=r1'))).toEqual(['run'])
  })

  it('refuses a kind there is not, and a cursor it did not give', async () => {
    expect(await refusal('GET', '/results?kind=nope')).toEqual({
      status: 422,
      code: 'invalid_input',
    })
    expect(await refusal('GET', '/results?after=nope')).toEqual({
      status: 422,
      code: 'invalid_cursor',
    })
  })
})

describe('the space results take', () => {
  it('is the person’s own, beside how much they may use', async () => {
    await kept('a', 1)
    await kept('b', 2, { bytes: 50 })
    await kept('theirs', 3, { ownerId: BOB.userId })
    const response = await harness.send('GET', '/results/usage')
    expect(await response.json()).toEqual({ usedBytes: 150, maxBytes: 1000 })
  })
})

describe('the file of a result', () => {
  it('is saved under its own name', async () => {
    await kept('a', 1, { fileName: 'Café.webp', bytes: 9 })
    const response = await harness.send('GET', '/results/a/file')
    expect(response.headers.get('Content-Type')).toBe('image/webp')
    expect(response.headers.get('Content-Disposition')).toContain(
      'Caf%C3%A9.webp',
    )
    expect(await response.text()).toBe('picture a')
  })
})

describe('deleting a result', () => {
  it('takes it from the list and tells the open tabs', async () => {
    await kept('a', 1)
    expect((await harness.send('DELETE', '/results/a')).status).toBe(204)
    expect(idsOf(await listed())).toEqual([])
    expect(harness.changes.eventsFor(ANN.userId)).toEqual([
      { type: 'results.changed' },
    ])
  })
})

it('someone else’s result looks the same as one there is not', async () => {
  await kept('theirs', 1, { ownerId: BOB.userId })
  for (const id of ['theirs', 'none']) {
    expect(await refusal('GET', `/results/${id}/file`)).toEqual(MISSING)
    expect(await refusal('DELETE', `/results/${id}`)).toEqual(MISSING)
  }
  expect(await harness.results.findById('theirs')).not.toBeNull()
})
