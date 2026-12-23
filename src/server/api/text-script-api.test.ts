// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import { ApiHarness, DEFAULT_SCRIPT } from '../testing/api-harness.ts'

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

afterAll(() => {
  expect(harness.api.untried(apiContract.textScript)).toEqual([])
})

const save = (body: unknown): Promise<Response> =>
  harness.send('PUT', '/text-script', body)

describe('the script text is read in', () => {
  it('is the first one until another is chosen, by each person for themselves', async () => {
    const first = await (await harness.send('GET', '/text-script')).json()
    expect(first).toMatchObject({ script: DEFAULT_SCRIPT, updatedAt: null })
    expect(first.scripts).toHaveLength(2)

    const saved = await save({ revision: null, script: 'greek' })
    expect(saved.status).toBe(200)
    const chosen = await saved.json()
    expect(chosen).toMatchObject({ script: 'greek' })
    expect(await (await harness.send('GET', '/text-script')).json()).toEqual(
      chosen,
    )
    expect(harness.changes.eventsFor('ann')).toEqual([
      { type: 'texts.changed' },
    ])

    harness.actor = { userId: 'bob', name: 'Bob' }
    expect(
      await (await harness.send('GET', '/text-script')).json(),
    ).toMatchObject({ script: DEFAULT_SCRIPT })
  })

  it('refuses one there is not, and a choice made before another one', async () => {
    const unknown = await save({ revision: null, script: 'klingon' })
    expect(unknown.status).toBe(422)
    expect(await unknown.json()).toMatchObject({
      code: 'invalid_input',
      field: 'script',
    })
    await save({ revision: null, script: 'greek' })
    const late = await save({ revision: null, script: DEFAULT_SCRIPT })
    expect(late.status).toBe(409)
    expect(await late.json()).toMatchObject({ code: 'out_of_date' })
  })
})
