// @vitest-environment node
import { Readable } from 'node:stream'

import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import { createApiClient } from '@/features/api/api-client'
import { DOCUMENT_FILE_MEDIA_TYPE } from '@/features/documents/document-file'
import type { DocumentView } from '@/features/documents/document'
import { createPixelLayerStep } from '@/features/pipeline/layer-kinds'
import { createSharpStep } from '@/features/pipeline/pipeline'
import { emptyPlanInputs } from '@/features/pipeline/plan/plan-inputs'

import { LimitError, NotFoundError, ValidationError } from '../errors.ts'
import { MAX_DOCUMENTS_AT_ONCE } from '../services/chosen-images-service.ts'
import { API_URL, ApiHarness } from '../testing/api-harness.ts'

const IMAGE = '00000000-0000-4000-8000-0000000000f1'
const NOBODY = '00000000-0000-4000-8000-000000000000'
const BLUR = '00000000-0000-4000-8000-00000000000a'
const canvas = { width: 20, height: 10 }

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
  await harness.addImage(IMAGE)
})

afterAll(() => {
  expect(
    harness.api.untried(
      apiContract.documents,
      apiContract.drawing,
      apiContract.workflows.fromDocument,
      apiContract.workflows.embeddedLayer,
    ),
  ).toEqual([])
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

async function make(name: string): Promise<DocumentView> {
  const response = await harness.send('POST', '/documents', { canvas, name })
  expect(response.status).toBe(201)
  return response.json()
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

const blur = { ...createSharpStep('blur'), id: BLUR }
const addBlur = { type: 'add-step', step: blur, index: 0 }

describe('the list of documents', () => {
  it('gives a page of rows, searched and sorted', async () => {
    for (const name of ['Pear', 'Apple', 'Pineapple']) await make(name)
    const first = await ask('GET', '/documents?q=apple&sort=name&limit=1')
    expect(first).toMatchObject({
      status: 200,
      body: { items: [{ name: 'Apple', source: null }], previous: null },
    })
    const { next } = first.body as { next: string }
    expect(
      await ask('GET', `/documents?q=apple&sort=name&limit=1&after=${next}`),
    ).toMatchObject({ body: { items: [{ name: 'Pineapple' }], next: null } })
    expect(await ask('GET', `/documents?after=${next}`)).toEqual(
      refusal(422, 'invalid_cursor', 'after'),
    )
    expect(await ask('GET', '/documents?limit=1000')).toEqual(
      refusal(422, 'invalid_input', 'limit'),
    )
  })

  it('has only what is the person’s own', async () => {
    const { id } = await make('Mine')
    harness.actor = { userId: 'bea', name: 'Bea' }
    expect(await ask('GET', '/documents')).toMatchObject({
      body: { items: [] },
    })
    expect(await ask('GET', `/documents/${id}`)).toEqual(
      refusal(404, 'not_found'),
    )
    expect(await ask('DELETE', `/documents/${id}`)).toEqual(
      refusal(404, 'not_found'),
    )
  })
})

describe('making, opening and deleting a document', () => {
  it('opens an image, and gives the document back', async () => {
    const made = await ask('POST', '/documents', { sourceId: IMAGE })
    expect(made).toMatchObject({
      status: 201,
      body: { name: 'cat', source: { id: IMAGE }, revision: 0 },
    })
    const { id } = made.body as DocumentView
    expect((await ask('GET', `/documents/${id}`)).body).toEqual(made.body)
  })

  it('refuses what it cannot make one from', async () => {
    expect(await ask('POST', '/documents', { sourceId: NOBODY })).toEqual(
      refusal(404, 'not_found'),
    )
    expect(await ask('POST', '/documents', { canvas })).toEqual(
      refusal(422, 'invalid_input', 'name'),
    )
    expect(await ask('POST', '/documents')).toEqual(
      refusal(422, 'invalid_input'),
    )
  })

  it('makes one of each of several images, named or all a search finds', async () => {
    await harness.addImage('dog', 'dog.png')
    await harness.addImage('fox', 'fox.png')
    const named = await ask('POST', '/documents/from-images', {
      images: { ids: ['fox', 'dog'] },
    })
    expect(named).toMatchObject({
      status: 201,
      body: [{ name: 'fox' }, { name: 'dog' }],
    })
    expect(
      await ask('POST', '/documents/from-images', {
        images: { all: true, sort: 'name', except: ['dog'] },
      }),
    ).toMatchObject({ body: [{ name: 'cat' }, { name: 'fox' }] })
  })

  it('makes none when one of the images is missing or there are too many', async () => {
    const from = (images: unknown) =>
      ask('POST', '/documents/from-images', { images })
    expect(await from({ ids: [IMAGE, NOBODY] })).toEqual(
      refusal(404, 'not_found'),
    )
    expect(await from({ all: true, q: 'zebra' })).toEqual(
      refusal(422, 'invalid_input'),
    )
    expect(await from({ all: true, count: 2 })).toEqual(
      refusal(409, 'selection_changed', 'count'),
    )
    for (let made = 0; made < MAX_DOCUMENTS_AT_ONCE; made += 1) {
      await harness.addImage(`i${made}`)
    }
    expect(await from({ all: true })).toEqual(refusal(422, 'invalid_input'))
    expect(await ask('GET', '/documents')).toMatchObject({
      body: { items: [] },
    })
  })

  it('deletes one, unless a layer uses it', async () => {
    const used = await make('Used')
    const holder = await make('Holder')
    const step = {
      id: BLUR,
      kind: 'document-layer',
      documentId: used.id,
      enabled: true,
      opacity: 100,
      blend: 'normal',
      x: 0,
      y: 0,
      scale: 100,
      rotation: 0,
    }
    const added = await ask('POST', `/documents/${holder.id}/changes`, {
      revision: 0,
      change: { type: 'add-step', step, index: 0 },
    })
    expect(added.status).toBe(200)
    expect(await ask('DELETE', `/documents/${used.id}`)).toEqual(
      refusal(409, 'document_in_use'),
    )
    expect(await ask('DELETE', `/documents/${holder.id}`)).toEqual({
      status: 204,
      body: null,
    })
    expect((await ask('DELETE', `/documents/${used.id}`)).status).toBe(204)
  })
})

describe('renaming and moving a document', () => {
  it('answers with its row, and refuses a change made on an old one', async () => {
    const { id } = await make('Old')
    const other = await make('Other')
    const address = `/documents/${id}`
    expect(
      await ask('PATCH', address, {
        detailsRevision: 0,
        name: 'New',
        place: { before: other.id },
      }),
    ).toMatchObject({ status: 200, body: { name: 'New', detailsRevision: 1 } })
    expect(await ask('GET', '/documents')).toMatchObject({
      body: { items: [{ name: 'New' }, { name: 'Other' }] },
    })
    expect(
      await ask('PATCH', address, { detailsRevision: 0, name: 'Late' }),
    ).toEqual(refusal(409, 'out_of_date', 'detailsRevision'))
    expect(await ask('PATCH', address, { detailsRevision: 1 })).toEqual(
      refusal(422, 'invalid_input'),
    )
    expect(
      await ask('PATCH', address, {
        detailsRevision: 1,
        place: { after: NOBODY },
      }),
    ).toEqual(refusal(404, 'not_found', 'place'))
  })
})

describe('changing a document', () => {
  it('changes, undoes and redoes on the revision it names', async () => {
    const { id } = await make('Edited')
    const at = (what: string, body: object) =>
      ask('POST', `/documents/${id}/${what}`, body)
    expect(await at('changes', { revision: 0, change: addBlur })).toMatchObject(
      {
        status: 200,
        body: {
          revision: 1,
          canUndo: true,
          pipeline: { steps: [{ id: BLUR }] },
        },
      },
    )
    expect(await at('undo', { revision: 1 })).toMatchObject({
      body: { revision: 2, pipeline: { steps: [] } },
    })
    expect(await at('undo', { revision: 2 })).toEqual(
      refusal(422, 'nothing_to_undo'),
    )
    expect(await at('redo', { revision: 2 })).toMatchObject({
      body: { revision: 3, pipeline: { steps: [{ id: BLUR }] } },
    })
    expect(await at('redo', { revision: 3 })).toEqual(
      refusal(422, 'nothing_to_redo'),
    )
    for (const what of ['changes', 'undo', 'redo']) {
      const body = {
        revision: 0,
        ...(what === 'changes' ? { change: addBlur } : {}),
      }
      expect(await at(what, body)).toEqual(
        refusal(409, 'out_of_date', 'revision'),
      )
      expect(await at(what, { ...body, revision: -1 })).toEqual(
        refusal(422, 'invalid_input', 'revision'),
      )
      expect(await ask('POST', `/documents/${NOBODY}/${what}`, body)).toEqual(
        refusal(404, 'not_found'),
      )
    }
  })

  it('makes a change sent twice with one key once', async () => {
    const { id } = await make('Once')
    const send = () =>
      harness.handle(
        new Request(`${API_URL}/documents/${id}/changes`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Idempotency-Key': 'one',
          },
          body: JSON.stringify({ revision: 0, change: addBlur }),
        }),
      )
    const first = await (await send()).json()
    expect(await (await send()).json()).toEqual(first)
    expect(first.revision).toBe(1)
  })

  it('refuses a painting past what a person may keep', async () => {
    harness = await ApiHarness.start(answered, { strokeByteLimit: 1 })
    await harness.addImage(IMAGE)
    const made = await ask('POST', '/documents', { sourceId: IMAGE })
    const { id, pipeline } = made.body as DocumentView
    const stroke = {
      id: BLUR,
      tool: 'eraser',
      brush: { size: 4, hardness: 100, opacity: 100, flow: 100, spacing: 25 },
      points: [[1, 1, 1]],
      clip: [
        [0, 0],
        [4, 0],
        [4, 3],
        [0, 3],
      ],
    }
    expect(
      await ask('POST', `/documents/${id}/changes`, {
        revision: 0,
        change: {
          type: 'add-stroke',
          stepId: pipeline.steps[0]?.id,
          stroke,
        },
      }),
    ).toEqual(refusal(429, 'limit_reached'))
  })
})

describe('a document as a file', () => {
  const file = async () => ({
    stream: Readable.from([Buffer.from('ab'), Buffer.from('c')]),
    mediaType: DOCUMENT_FILE_MEDIA_TYPE,
    bytes: 3,
    fileName: 'Cat “1”.lemon',
  })

  it('is sent as it is read, under its name', async () => {
    harness = await ApiHarness.start(answered, {
      bundles: { openExport: file, importUpload: async () => make('x') },
    })
    const response = await harness.send('GET', `/documents/${NOBODY}/file`)
    expect(response.status).toBe(200)
    expect(response.headers.get('Content-Type')).toBe(DOCUMENT_FILE_MEDIA_TYPE)
    expect(response.headers.get('Content-Length')).toBe('3')
    expect(response.headers.get('Content-Disposition')).toContain(
      'filename*=UTF-8',
    )
    expect(response.headers.get('X-Request-Id')).not.toBeNull()
    expect(response.headers.get('RateLimit')).toContain('"upload"')
    expect(await response.text()).toBe('abc')

    const client = createApiClient({ url: API_URL, fetch: harness.handle })
    const blob = await client.documents.file({ params: { id: NOBODY } })
    expect(await blob.text()).toBe('abc')
  })

  it('becomes a document again, its body, type and declared size passed on', async () => {
    const view = await make('Imported')
    const uploads: unknown[] = []
    harness = await ApiHarness.start(answered, {
      bundles: {
        openExport: file,
        importUpload: async (_actor, { mediaType, body, bytes }) => {
          if (!(body instanceof ReadableStream)) {
            throw new ValidationError('Send a file.')
          }
          const text = await new Response(body).text()
          uploads.push({ mediaType, bytes, text })
          if (bytes === 5) throw new LimitError('Too large.')
          return view
        },
      },
    })
    const upload = async (body: string): Promise<Answer> => {
      const response = await harness.handle(
        new Request(`${API_URL}/documents/import`, {
          method: 'POST',
          headers: {
            'Content-Type': DOCUMENT_FILE_MEDIA_TYPE,
            'Content-Length': String(body.length),
          },
          body,
        }),
      )
      return { status: response.status, body: await response.json() }
    }
    expect(await upload('abc')).toEqual({ status: 201, body: view })
    expect(uploads).toEqual([
      { mediaType: DOCUMENT_FILE_MEDIA_TYPE, bytes: 3, text: 'abc' },
    ])
    expect(await upload('abcde')).toEqual(refusal(429, 'limit_reached'))
    expect(await ask('POST', '/documents/import')).toEqual(
      refusal(422, 'invalid_input'),
    )
  })

  it('is refused for one that is not there or is too large', async () => {
    for (const [error, expected] of [
      [new NotFoundError('Gone.'), refusal(404, 'not_found')],
      [new LimitError('Too large.'), refusal(429, 'limit_reached')],
    ] as const) {
      harness = await ApiHarness.start(answered, {
        bundles: {
          openExport: () => Promise.reject(error),
          importUpload: () => Promise.reject(error),
        },
      })
      expect(await ask('GET', `/documents/${NOBODY}/file`)).toEqual(expected)
    }
  })
})

describe('a LUT of a document', () => {
  it('is made as asked, and says what it leaves out', async () => {
    const lut = {
      id: 'lut',
      name: 'Poster',
      category: null,
      subcategory: null,
      description: null,
      dimension: 3 as const,
      size: 17,
      bytes: 100,
      createdAt: '2026-01-01T00:00:00.000Z',
    }
    const leftOut = [{ stepId: BLUR, name: 'Blur', reason: 'Not a colour.' }]
    const asked: unknown[] = []
    harness = await ApiHarness.start(answered, {
      lutExports: {
        export: async (_actor, id, input) => {
          asked.push([id, input])
          if (id === NOBODY) throw new NotFoundError('Gone.')
          return { lut, leftOut }
        },
      },
    })
    expect(
      await ask('POST', '/documents/one/lut-exports', { grid: 17 }),
    ).toEqual({ status: 201, body: { lut, leftOut } })
    expect(asked).toEqual([['one', { grid: 17 }]])
    expect(await ask('POST', `/documents/${NOBODY}/lut-exports`, {})).toEqual(
      refusal(404, 'not_found'),
    )
  })

  it('is refused on a grid there is not', async () => {
    harness = await ApiHarness.start(answered, {
      lutExports: {
        export: () => Promise.reject(new ValidationError('Not that grid.')),
      },
    })
    expect(
      await ask('POST', '/documents/one/lut-exports', { grid: 20 }),
    ).toEqual(refusal(422, 'invalid_input'))
  })
})

describe('what a document is drawn with', () => {
  it('comes whole, or one thing at a time by its address', async () => {
    const asked: unknown[] = []
    harness = await ApiHarness.start(answered, {
      renders: {
        planInputs: async (_actor, id) => {
          if (id === NOBODY) throw new NotFoundError('Gone.')
          return emptyPlanInputs()
        },
        drawingPart: async (_actor, address) => {
          asked.push(address)
          if (asked.length > 1) throw new ValidationError('Not that.')
          return emptyPlanInputs()
        },
      },
    })
    expect(await ask('GET', '/documents/one/drawing')).toEqual({
      status: 200,
      body: emptyPlanInputs(),
    })
    expect(await ask('GET', `/documents/${NOBODY}/drawing`)).toEqual(
      refusal(404, 'not_found'),
    )
    expect((await ask('GET', '/drawing/painting/s1')).status).toBe(200)
    expect(asked).toEqual([{ kind: 'painting', id: 's1' }])
    expect(await ask('GET', '/drawing/nope/s1')).toEqual(
      refusal(422, 'invalid_input'),
    )
  })
})

describe('documents and workflows made from each other', () => {
  /** A document with one image, and that layer's id. */
  async function withImage(): Promise<{ id: string; layer: string }> {
    const { body } = await ask('POST', '/documents', { sourceId: IMAGE })
    const { id, pipeline } = body as DocumentView
    return { id, layer: pipeline.steps[0]?.id ?? '' }
  }

  it('makes a workflow from a document, then a document from that', async () => {
    const { id, layer } = await withImage()
    expect(await ask('GET', `/documents/${id}/input-layers`)).toEqual({
      status: 200,
      body: [{ id: layer, name: 'cat.png' }],
    })
    const asked = { documentId: id, inputLayer: layer, images: 'keep' }
    const made = await ask('POST', '/workflows/from-document', asked)
    expect(made).toMatchObject({
      status: 201,
      body: { name: 'cat', inputs: [IMAGE] },
    })
    const workflowId = (made.body as { id: string }).id
    expect(
      await ask('POST', '/workflows/from-document', { ...asked, name: 'Cat' }),
    ).toEqual(refusal(409, 'name_in_use', 'name'))
    expect(
      await ask('POST', '/documents/from-workflow', { workflowId }),
    ).toMatchObject({
      status: 201,
      body: { name: 'cat 2', source: { id: IMAGE } },
    })
    expect(
      await ask('POST', `/workflows/${workflowId}/embedded-layers`, {}),
    ).toMatchObject({
      status: 200,
      body: { kind: 'embedded-document', name: 'cat' },
    })
  })

  it('embeds what a document layer uses', async () => {
    const used = await withImage()
    const holder = await make('Holder')
    const { opacity, blend, x, y, scale, rotation } = {
      ...createPixelLayerStep(IMAGE),
    }
    const step = {
      id: BLUR,
      kind: 'document-layer',
      documentId: used.id,
      enabled: true,
      opacity,
      blend,
      x,
      y,
      scale,
      rotation,
    }
    await ask('POST', `/documents/${holder.id}/changes`, {
      revision: 0,
      change: { type: 'add-step', step, index: 0 },
    })
    expect(
      await ask('POST', `/documents/${holder.id}/embedded-layers`, {
        stepId: BLUR,
      }),
    ).toMatchObject({
      status: 200,
      body: { id: BLUR, kind: 'embedded-document', name: 'cat' },
    })
  })

  it('refuses what is missing or not someone’s own', async () => {
    const missing = [
      ['GET', `/documents/${NOBODY}/input-layers`, undefined],
      [
        'POST',
        '/workflows/from-document',
        { documentId: NOBODY, inputLayer: 'new', images: 'keep' },
      ],
      ['POST', '/documents/from-workflow', { workflowId: NOBODY }],
      ['POST', `/documents/${NOBODY}/embedded-layers`, { stepId: 'a' }],
      ['POST', `/workflows/${NOBODY}/embedded-layers`, {}],
    ] as const
    for (const [method, address, body] of missing) {
      expect(await ask(method, address, body)).toEqual(
        refusal(404, 'not_found'),
      )
    }
    const { id } = await withImage()
    const wrong = [
      ['GET', `/documents/${id}/input-layers?stepId=`, undefined, 'stepId'],
      ['POST', '/workflows/from-document', {}, 'documentId'],
      ['POST', '/documents/from-workflow', {}, 'workflowId'],
      ['POST', `/documents/${id}/embedded-layers`, {}, 'stepId'],
      ['POST', `/workflows/${NOBODY}/embedded-layers`, { a: 1 }, undefined],
    ] as const
    for (const [method, address, body, field] of wrong) {
      expect(await ask(method, address, body)).toEqual(
        refusal(422, 'invalid_input', field),
      )
    }
  })
})
