// @vitest-environment node
import { Readable } from 'node:stream'

import { afterAll, beforeEach, describe, expect, it, vi } from 'vitest'

import { apiContract } from '@/features/api/contract'
import type { Page } from '@/features/lists/list-query'
import { canvasOfSize } from '@/features/pipeline/canvas'
import { createWorkflowLayerStep } from '@/features/pipeline/layer-kinds'
import { RunState } from '@/features/workflows/workflow-run'
import type { RunView } from '@/features/workflows/workflow-run'
import type { WorkflowView } from '@/features/workflows/workflow-view'

import { ApiHarness } from '../testing/api-harness.ts'

const IMAGE = '00000000-0000-4000-8000-0000000000f1'
const OTHER_IMAGE = '00000000-0000-4000-8000-0000000000f2'
const NOBODY = '00000000-0000-4000-8000-000000000000'

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
  await harness.addImage(IMAGE)
  await harness.addImage(OTHER_IMAGE, 'dog.png')
})

afterAll(() => {
  // The documents' test tries the two that need a document too.
  const {
    fromDocument: _fromDocument,
    embeddedLayer: _embeddedLayer,
    ...workflows
  } = apiContract.workflows
  expect(harness.api.untried(workflows, apiContract.runs)).toEqual([])
})

type Answer = { status: number; body: unknown }

async function ask(
  method: string,
  address: string,
  body?: unknown,
): Promise<Answer> {
  const response = await harness.send(method, address, body)
  const text = await response.text()
  return {
    status: response.status,
    body: text === '' ? null : JSON.parse(text),
  }
}

async function make(name: string): Promise<WorkflowView> {
  const { status, body } = await ask('POST', '/workflows', { name })
  expect(status).toBe(201)
  return body as WorkflowView
}

function refusal(status: number, code: string, field?: string) {
  return {
    status,
    body: {
      data: [],
      code,
      error: expect.any(String),
      requestId: expect.any(String),
      ...(field === undefined ? {} : { field }),
    },
  }
}

const setCanvas = { type: 'set-canvas', canvas: canvasOfSize(30, 20) }

describe('the list of workflows', () => {
  it('gives a page of rows, searched and sorted, without their steps', async () => {
    for (const name of ['Pear', 'Apple', 'Pineapple']) await make(name)
    const first = await ask('GET', '/workflows?q=apple&sort=name&limit=1')
    expect(first).toEqual({
      status: 200,
      body: {
        items: [
          {
            id: expect.any(String),
            name: 'Apple',
            revision: 0,
            detailsRevision: 0,
            updatedAt: expect.any(String),
          },
        ],
        next: expect.any(String),
        previous: null,
      },
    })
    const { next } = first.body as { next: string }
    expect(
      await ask('GET', `/workflows?q=apple&sort=name&limit=1&after=${next}`),
    ).toMatchObject({ body: { items: [{ name: 'Pineapple' }], next: null } })
    expect(await ask('GET', `/workflows?after=${next}`)).toEqual(
      refusal(422, 'invalid_cursor', 'after'),
    )
    expect(await ask('GET', '/workflows?sort=order')).toEqual(
      refusal(422, 'invalid_input', 'sort'),
    )
  })

  it.each([
    ['POST', '/workflows', { name: ' ' }, 'name'],
    ['GET', `/workflows/free-name?like=${'x'.repeat(81)}`, undefined, 'like'],
  ])(
    'refuses a name that cannot be one: %s %s',
    async (method, address, body, field) => {
      expect(await ask(method, address, body)).toEqual(
        refusal(422, 'invalid_input', field),
      )
    },
  )

  it('has only what is the person’s own', async () => {
    const { id } = await make('Mine')
    harness.actor = { userId: 'bea', name: 'Bea' }
    expect(await ask('GET', '/workflows')).toMatchObject({
      body: { items: [] },
    })
    const refused = refusal(404, 'not_found')
    const address = `/workflows/${id}`
    expect(await ask('GET', address)).toEqual(refused)
    expect(await ask('DELETE', address)).toEqual(refused)
    expect(
      await ask('PATCH', address, { detailsRevision: 0, name: 'Stolen' }),
    ).toEqual(refused)
    expect(await ask('POST', `${address}/runs`, {})).toEqual(refused)
  })
})

describe('making, renaming and deleting a workflow', () => {
  it('gives it back as it was made', async () => {
    const made = await make('Resize')
    expect(made).toMatchObject({ name: 'Resize', inputs: [], revision: 0 })
    expect((await ask('GET', `/workflows/${made.id}`)).body).toEqual(made)
    await expect(ask('DELETE', `/workflows/${made.id}`)).resolves.toEqual({
      status: 204,
      body: null,
    })
    expect(await ask('GET', `/workflows/${made.id}`)).toEqual(
      refusal(404, 'not_found'),
    )
  })

  it('keeps one a layer uses', async () => {
    const { id } = await make('Used')
    const { body } = await ask('POST', '/documents', { sourceId: IMAGE })
    const holder = (body as { id: string }).id
    await ask('POST', `/documents/${holder}/changes`, {
      revision: 0,
      change: { type: 'add-step', step: createWorkflowLayerStep(id), index: 1 },
    })
    expect(await ask('DELETE', `/workflows/${id}`)).toEqual(
      refusal(409, 'workflow_in_use'),
    )
  })

  it('names one that is given no name, and says which names are free', async () => {
    expect((await ask('POST', '/workflows', {})).body).toMatchObject({
      name: 'Workflow 1',
    })
    expect(await ask('GET', '/workflows/free-name')).toEqual({
      status: 200,
      body: { name: 'Workflow 2' },
    })
    await make('Cat')
    expect((await ask('GET', '/workflows/free-name?like=cat')).body).toEqual({
      name: 'cat 2',
    })
  })

  it('refuses a name another has, and a rename made on an old one', async () => {
    const { id } = await make('Resize')
    await make('Flip')
    const taken = refusal(409, 'name_in_use', 'name')
    expect(await ask('POST', '/workflows', { name: 'flip' })).toEqual(taken)
    const address = `/workflows/${id}`
    expect(
      await ask('PATCH', address, { detailsRevision: 0, name: 'FLIP' }),
    ).toEqual(taken)
    expect(
      await ask('PATCH', address, { detailsRevision: 0, name: 'Scale' }),
    ).toMatchObject({
      status: 200,
      body: { id, name: 'Scale', revision: 0, detailsRevision: 1 },
    })
    expect(
      await ask('PATCH', address, { detailsRevision: 0, name: 'Late' }),
    ).toEqual(refusal(409, 'out_of_date', 'detailsRevision'))
    expect(await ask('PATCH', address, { name: 'Scale' })).toEqual(
      refusal(422, 'invalid_input', 'detailsRevision'),
    )
  })
})

describe('editing a workflow', () => {
  it('changes, undoes and redoes on the revision it names', async () => {
    const { id } = await make('Resize')
    const address = `/workflows/${id}`
    const change = { revision: 0, change: setCanvas }
    expect(await ask('POST', `${address}/changes`, change)).toMatchObject({
      status: 200,
      body: { revision: 1, canUndo: true, pipeline: { canvas: { width: 30 } } },
    })
    expect(await ask('POST', `${address}/changes`, change)).toEqual(
      refusal(409, 'out_of_date', 'revision'),
    )
    expect(
      await ask('POST', `${address}/changes`, {
        revision: 1,
        change: { type: 'nothing' },
      }),
    ).toMatchObject({ status: 422 })
    expect(await ask('POST', `${address}/undo`, { revision: 1 })).toMatchObject(
      { body: { revision: 2, canUndo: false, canRedo: true } },
    )
    expect(await ask('POST', `${address}/undo`, { revision: 2 })).toEqual(
      refusal(422, 'nothing_to_undo'),
    )
    expect(await ask('POST', `${address}/redo`, { revision: 2 })).toMatchObject(
      { body: { revision: 3, canUndo: true, canRedo: false } },
    )
    expect(await ask('POST', `${address}/redo`, { revision: 3 })).toEqual(
      refusal(422, 'nothing_to_redo'),
    )
  })
})

describe.each(['undo', 'redo', 'changes'])('%s', (step) => {
  const asked = { revision: 0, change: setCanvas }
  const body = step === 'changes' ? asked : { revision: 0 }

  it('is refused for a workflow that is not there', async () => {
    expect(await ask('POST', `/workflows/${NOBODY}/${step}`, body)).toEqual(
      refusal(404, 'not_found'),
    )
  })

  it('is refused without the revision it is made on, or on an old one', async () => {
    const { id } = await make('Resize')
    await ask('POST', `/workflows/${id}/changes`, asked)
    const address = `/workflows/${id}/${step}`
    expect(await ask('POST', address, body)).toEqual(
      refusal(409, 'out_of_date', 'revision'),
    )
    expect(
      await ask('POST', address, { ...body, revision: undefined }),
    ).toEqual(refusal(422, 'invalid_input', 'revision'))
  })
})

describe('adding images to a workflow', () => {
  it('adds each once, and changes nothing when it has them all', async () => {
    const { id } = await make('Resize')
    const address = `/workflows/${id}/images`
    const added = await ask('POST', address, {
      revision: 0,
      images: { ids: [IMAGE] },
    })
    expect(added).toMatchObject({
      status: 200,
      body: { revision: 1, inputs: [IMAGE] },
    })
    expect(
      await ask('POST', address, { revision: 1, images: { all: true } }),
    ).toMatchObject({ body: { revision: 2 } })
    const all = await ask('GET', `/workflows/${id}`)
    expect(all.body).toMatchObject({
      inputs: [IMAGE, OTHER_IMAGE],
    })
    expect(
      await ask('POST', address, { revision: 2, images: { ids: [IMAGE] } }),
    ).toMatchObject({ body: { revision: 2 } })
  })

  it('is refused when all are not as many as were seen, as a run on them is', async () => {
    const { id } = await make('Resize')
    const images = { all: true, count: 3 }
    const changed = refusal(409, 'selection_changed', 'count')
    expect(
      await ask('POST', `/workflows/${id}/images`, { revision: 0, images }),
    ).toEqual(changed)
    expect(await ask('POST', `/workflows/${id}/runs`, { images })).toEqual(
      changed,
    )
    expect(
      await ask('POST', `/workflows/${NOBODY}/images`, {
        revision: 0,
        images: { ids: [IMAGE] },
      }),
    ).toEqual(refusal(404, 'not_found'))
  })

  it('is refused on an old revision, and without saying which images', async () => {
    const { id } = await make('Resize')
    const address = `/workflows/${id}/images`
    await ask('POST', address, { revision: 0, images: { ids: [IMAGE] } })
    expect(
      await ask('POST', address, {
        revision: 0,
        images: { ids: [OTHER_IMAGE] },
      }),
    ).toEqual(refusal(409, 'out_of_date', 'revision'))
    expect(
      await ask('POST', address, { revision: 1, images: { ids: [] } }),
    ).toMatchObject(refusal(422, 'invalid_input'))
  })
})

describe('the runs of a workflow', () => {
  async function withImages(name: string): Promise<string> {
    const { id } = await make(name)
    await ask('POST', `/workflows/${id}/changes`, {
      revision: 0,
      change: { type: 'set-inputs', sourceIds: [IMAGE, OTHER_IMAGE] },
    })
    return id
  }

  async function start(id: string, ids?: string[]): Promise<RunView> {
    const { status, body } = await ask('POST', `/workflows/${id}/runs`, {
      images: ids && { ids },
    })
    expect(status).toBe(201)
    return body as RunView
  }

  it('starts one on the images chosen, or on all of them', async () => {
    const id = await withImages('Resize')
    expect(await start(id, [OTHER_IMAGE])).toMatchObject({
      workflowId: id,
      sourceIds: [OTHER_IMAGE],
      state: RunState.Running,
      progress: 0,
      items: [{ sourceId: OTHER_IMAGE, state: 'waiting', resultIds: [] }],
    })
    expect(await start(id)).toMatchObject({ sourceIds: [IMAGE, OTHER_IMAGE] })
    expect(
      await ask('POST', `/workflows/${id}/runs`, {
        images: { ids: [NOBODY] },
      }),
    ).toEqual(refusal(422, 'invalid_input'))
  })

  it('lists them a page at a time, of one workflow or by name', async () => {
    const flip = await start(await withImages('Flip'))
    const scaled = await withImages('Scale')
    const first = await start(scaled)
    const second = await start(scaled)
    const listed = async (query: string): Promise<string[]> => {
      const { body } = await ask('GET', `/runs?${query}`)
      return (body as Page<RunView>).items.map(({ id }) => id).sort()
    }
    expect(await listed('')).toEqual([flip.id, first.id, second.id].sort())
    expect(await listed(`workflowId=${scaled}`)).toEqual(
      [first.id, second.id].sort(),
    )
    expect(await listed('q=fli')).toEqual([flip.id])
    const page = (await ask('GET', '/runs?limit=2')).body
    expect(page).toMatchObject({ next: expect.any(String), previous: null })
    const { next } = page as { next: string }
    expect(await ask('GET', `/runs?sort=oldest&after=${next}`)).toEqual(
      refusal(422, 'invalid_cursor', 'after'),
    )
    expect(await ask('GET', '/runs?sort=name')).toEqual(
      refusal(422, 'invalid_input', 'sort'),
    )
  })

  it('refuses more work than a person may have waiting', async () => {
    harness = await ApiHarness.start(answered, { waitingJobLimit: 1 })
    await harness.addImage(IMAGE)
    await harness.addImage(OTHER_IMAGE, 'dog.png')
    const id = await withImages('Resize')
    expect(await ask('POST', `/workflows/${id}/runs`, {})).toEqual(
      refusal(429, 'limit_reached'),
    )
    expect((await ask('GET', '/runs')).body).toMatchObject({ items: [] })
  })

  it('gives its finished images as one file', async () => {
    const run = await start(await withImages('Resize'))
    vi.spyOn(harness.workflows, 'openRunArchive').mockResolvedValue({
      stream: Readable.from([Buffer.from('zip')]),
      fileName: 'Resize.zip',
      bytes: 3,
      mediaType: 'application/zip',
    })
    const response = await harness.send('GET', `/runs/${run.id}/file`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe('application/zip')
    expect(response.headers.get('Content-Disposition')).toContain('Resize.zip')
    expect(await response.text()).toBe('zip')
  })

  it('stops one, then deletes it', async () => {
    const run = await start(await withImages('Resize'))
    const address = `/runs/${run.id}`
    expect(await ask('GET', address)).toEqual({ status: 200, body: run })
    expect(await ask('DELETE', address)).toEqual(
      refusal(409, 'run_in_progress'),
    )
    expect(await ask('POST', `${address}/cancel`)).toMatchObject({
      status: 200,
      body: { state: RunState.Cancelled, jobs: { cancelled: 2 } },
    })
    expect(await ask('GET', `${address}/file`)).toMatchObject({ status: 422 })
    expect(await ask('DELETE', address)).toEqual({ status: 204, body: null })
    expect(await ask('GET', address)).toEqual(refusal(404, 'not_found'))
  })

  it('hides another person’s', async () => {
    const { id } = await start(await withImages('Resize'))
    harness.actor = { userId: 'bea', name: 'Bea' }
    const refused = refusal(404, 'not_found')
    expect(await ask('GET', `/runs/${id}`)).toEqual(refused)
    expect(await ask('POST', `/runs/${id}/cancel`)).toEqual(refused)
    expect(await ask('DELETE', `/runs/${id}`)).toEqual(refused)
    expect(await ask('GET', `/runs/${id}/file`)).toEqual(refused)
    expect((await ask('GET', '/runs')).body).toMatchObject({ items: [] })
  })
})
