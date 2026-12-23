// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import type {
  ImagePage,
  ImageSearchPage,
} from '@/features/sources/search-match'

import type { Actor } from '../domain/actor.ts'
import {
  API_URL,
  ApiHarness,
  DEFAULT_SCRIPT,
  SEARCH_MODEL,
} from '../testing/api-harness.ts'

const BOB: Actor = { userId: 'bob', name: 'Bob' }
const AT = '2026-01-01T00:00:00.000Z'
const NUMBERS = Float32Array.from({ length: 768 }, (_, index) =>
  index === 0 ? 1 : 0,
)
const MISSING = { status: 404, code: 'not_found' }

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

afterAll(() => {
  expect(harness.api.untried(apiContract.images)).toEqual([])
})

async function listed(query = ''): Promise<ImagePage> {
  const response = await harness.send('GET', `/images${query}`)
  expect(response.status).toBe(200)
  return response.json()
}

async function refusal(
  method: string,
  address: string,
  body?: unknown,
): Promise<{ status: number; code: string }> {
  const response = await harness.send(method, address, body)
  const { code } = await response.json()
  return { status: response.status, code }
}

async function addForBob(id: string): Promise<void> {
  await harness.addImage(id, 'theirs.png', { ownerId: BOB.userId })
}

describe('the list of images', () => {
  it('gives a page of the person’s own, and the pages beside it', async () => {
    await harness.addImage('a', 'img10.png')
    await harness.addImage('b', 'img2.png')
    await harness.addImage('c', 'Art.png')
    await addForBob('d')

    const first = await listed('?sort=name&limit=2')
    expect(first.items.map(({ id }) => id)).toEqual(['c', 'b'])
    expect(first.previous).toBeNull()
    const second = await listed(`?sort=name&limit=2&after=${first.next}`)
    expect(second.items.map(({ id }) => id)).toEqual(['a'])
    expect(second.next).toBeNull()
    expect(
      await listed(`?sort=name&limit=2&before=${second.previous}`),
    ).toEqual(first)
  })

  it('starts with the newest, and can start with the largest', async () => {
    await harness.addImage('old', 'a.png', { bytes: 900 })
    await harness.addImage('new', 'b.png', {
      createdAt: '2026-02-01T00:00:00.000Z',
    })
    expect((await listed()).items[0]?.id).toBe('new')
    expect((await listed('?sort=largest')).items[0]?.id).toBe('old')
  })

  it('refuses an order there is not, and a cursor of another order', async () => {
    await harness.addImage('a')
    await harness.addImage('b')
    expect(await refusal('GET', '/images?sort=prettiest')).toEqual({
      status: 422,
      code: 'invalid_input',
    })
    const { next } = await listed('?limit=1')
    expect(
      await refusal('GET', `/images?sort=name&after=${next}`),
    ).toMatchObject({ code: 'invalid_cursor' })
  })
})

const PNG = Uint8Array.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2,
])

async function upload(
  headers: Record<string, string>,
  body: Uint8Array<ArrayBuffer> = PNG,
): Promise<Response> {
  return harness.handle(
    new Request(`${API_URL}/images`, { method: 'POST', headers, body }),
  )
}

describe('an upload', () => {
  const headers = {
    'Content-Type': 'image/png',
    'X-File-Name': 'caf%C3%A9.png',
  }

  it('adds the image once, however often it is sent', async () => {
    const response = await upload(headers)
    expect(response.status).toBe(201)
    expect(response.headers.get('RateLimit')).toContain('"upload"')
    const image = await response.json()
    expect(image).toMatchObject({ fileName: 'café.png', bytes: PNG.length })
    expect(await (await upload(headers)).json()).toEqual(image)
    expect((await listed()).items).toEqual([image])
  })

  it('refuses a type that is not an image’s, bytes of another type, and a file that is too large', async () => {
    const code = async (response: Response) => (await response.json()).code
    expect(
      await code(await upload({ ...headers, 'Content-Type': 'text/html' })),
    ).toBe('invalid_input')
    expect(
      await code(await upload({ ...headers, 'Content-Type': 'image/gif' })),
    ).toBe('invalid_input')
    expect(await code(await upload({ 'Content-Type': 'image/png' }))).toBe(
      'unreadable_request',
    )
    harness = await ApiHarness.start(answered, { uploadByteLimit: 5 })
    const large = await upload(headers)
    expect(await code(large)).toBe('limit_reached')
    expect((await listed()).total).toBe(0)
  })
})

describe('a search', () => {
  beforeEach(async () => {
    await harness.addImage('a', 'cat 10.png')
    await harness.addImage('b', 'cat 2.png')
    await harness.addImage('c', 'dog.png')
    await harness.captions.write('c', 'A cat with a dog', AT, null)
    await addForBob('d')
  })

  async function searched(query: string): Promise<ImageSearchPage> {
    const response = await harness.send('GET', `/images/search${query}`)
    expect(response.status).toBe(200)
    return response.json()
  }

  it('gives a page of what it finds, how each was found and how many there are', async () => {
    const first = await searched('?q=cat&sort=name&limit=2')
    expect(first.items.map(({ image, by }) => [image.id, by])).toEqual([
      ['b', 'name'],
      ['a', 'name'],
    ])
    expect(first).toMatchObject({ total: 3, waiting: 3, notice: null })
    const second = await searched(
      `?q=cat&sort=name&limit=2&after=${first.next}`,
    )
    expect(second.items).toMatchObject([{ image: { id: 'c' }, by: 'caption' }])
  })

  it('says why nothing was found by meaning', async () => {
    await harness.numbers.put('a', SEARCH_MODEL, NUMBERS, AT)
    expect((await searched('?q=cat')).notice).toContain('not ready')
  })

  it('finds by words alone when asked to, saying nothing of meaning', async () => {
    await harness.numbers.put('a', SEARCH_MODEL, NUMBERS, AT)
    const found = await searched('?q=cat&meaning=false')
    expect(found).toMatchObject({ total: 3, notice: null })
    expect(
      await refusal('GET', '/images/search?q=cat&meaning=perhaps'),
    ).toEqual({ status: 422, code: 'invalid_input' })
  })

  it('refuses no words, and a cursor of another search', async () => {
    expect(await refusal('GET', '/images/search?q=%20')).toEqual({
      status: 422,
      code: 'invalid_input',
    })
    const { next } = await searched('?q=cat&limit=1')
    expect(
      await refusal('GET', `/images/search?q=dog&after=${next}`),
    ).toMatchObject({ code: 'invalid_cursor' })
  })

  it('says how many images still wait to be found by meaning', async () => {
    const response = await harness.send('GET', '/images/search/waiting')
    expect(await response.json()).toEqual({ waiting: 3 })
  })
})

describe('images like one', () => {
  it('are given closest first, once the image is worked out', async () => {
    await harness.addImage('a')
    await harness.addImage('b')
    await addForBob('theirs')
    expect(await refusal('GET', '/images/a/similar')).toEqual({
      status: 503,
      code: 'unavailable',
    })
    for (const id of ['a', 'b', 'theirs']) {
      await harness.numbers.put(id, SEARCH_MODEL, NUMBERS, AT)
    }
    const response = await harness.send('GET', '/images/a/similar')
    const { items, waiting } = await response.json()
    expect(items).toMatchObject([{ image: { id: 'b' }, by: 'meaning' }])
    expect(waiting).toBe(0)
    expect(await refusal('GET', '/images/theirs/similar')).toEqual(MISSING)
  })

  it('cannot be found for one that could not be read', async () => {
    await harness.addImage('a')
    await harness.numbers.put('a', SEARCH_MODEL, null, AT)
    expect(await refusal('GET', '/images/a/similar')).toEqual({
      status: 409,
      code: 'conflict',
    })
  })
})

describe('deleting images', () => {
  beforeEach(async () => {
    await harness.addImage('a', 'cat.png')
    await harness.addImage('b', 'cats.png')
    await harness.addImage('c', 'dog.png')
    await addForBob('theirs')
  })

  async function deleted(body: unknown): Promise<unknown> {
    const response = await harness.send('POST', '/images/delete', body)
    expect(response.status).toBe(200)
    return response.json()
  }
  const left = async () =>
    (await listed('?sort=name')).items.map(({ id }) => id)

  it('takes those named, and says why one was left', async () => {
    await harness.send('POST', '/documents', { name: 'Poster', sourceId: 'a' })
    expect(await deleted({ ids: ['a', 'b', 'theirs'] })).toMatchObject({
      deleted: 1,
      refused: 2,
      refusals: [
        { id: 'a', fileName: 'cat.png', because: 'image_in_use' },
        { id: 'theirs', fileName: null, because: 'not_found' },
      ],
    })
    expect(await left()).toEqual(['a', 'c'])
    expect(await harness.sources.findById('theirs')).not.toBeNull()
  })

  it('takes all a search finds, without those left out', async () => {
    expect(await deleted({ all: true, q: 'cat', except: ['b'] })).toEqual({
      deleted: 1,
      refused: 0,
      refusals: [],
    })
    expect(await left()).toEqual(['b', 'c'])
  })

  it('deletes nothing when all are not as many as were seen', async () => {
    const before = await listed()
    expect(
      await refusal('POST', '/images/delete', {
        all: true,
        count: before.total + 1,
      }),
    ).toEqual({ status: 409, code: 'selection_changed' })
    expect(await listed()).toEqual(before)
  })

  it('takes the whole library, and nobody else’s', async () => {
    expect(await deleted({ all: true })).toMatchObject({ deleted: 3 })
    expect(await left()).toEqual([])
    expect(await harness.sources.findById('theirs')).not.toBeNull()
  })

  it('refuses to guess what was meant', async () => {
    for (const body of [
      {},
      { ids: [] },
      { all: false },
      { ids: ['a'], all: true },
      { q: 'cat' },
    ]) {
      expect(await refusal('POST', '/images/delete', body)).toEqual({
        status: 422,
        code: 'invalid_input',
      })
    }
    expect(await left()).toHaveLength(3)
  })
})

describe('a caption of one’s own', () => {
  it('is kept on the revision it was made on', async () => {
    await harness.addImage('a')
    const write = (revision: string | null, text: string) =>
      harness.send('PUT', '/images/a/caption', { revision, text })
    const first = await (await write(null, 'A cat')).json()
    expect(first).toMatchObject({ text: 'A cat', writtenBy: 'person' })
    const second = await (await write(first.revision, 'My cat')).json()
    expect(second.text).toBe('My cat')
    expect(second.revision > first.revision).toBe(true)
    for (const stale of [null, first.revision]) {
      expect(
        await refusal('PUT', '/images/a/caption', {
          revision: stale,
          text: 'Lost',
        }),
      ).toEqual({ status: 409, code: 'out_of_date' })
    }
    expect(harness.changes.eventsFor('ann')).toContainEqual({
      type: 'captions.changed',
    })
  })

  it('is refused when it is empty, or of an image that is not there', async () => {
    await harness.addImage('a')
    expect(
      await refusal('PUT', '/images/a/caption', { revision: null, text: ' ' }),
    ).toEqual({ status: 422, code: 'invalid_input' })
    expect(
      await refusal('PUT', '/images/none/caption', {
        revision: null,
        text: 'A cat',
      }),
    ).toEqual(MISSING)
  })
})

describe('images looked up by id', () => {
  it('are given in one answer, without those that are missing or someone else’s', async () => {
    await harness.addImage('a')
    await harness.addImage('b')
    await addForBob('theirs')
    const response = await harness.send(
      'GET',
      '/images/look-up?ids=b,theirs,none,a',
    )
    const images: Array<{ id: string }> = await response.json()
    expect(images.map(({ id }) => id).sort()).toEqual(['a', 'b'])
  })

  it('are refused without ids, and when they are too many', async () => {
    const many = Array.from({ length: 101 }, (_, index) => `i${index}`)
    for (const ids of ['', many.join(',')]) {
      expect(await refusal('GET', `/images/look-up?ids=${ids}`)).toEqual({
        status: 422,
        code: 'invalid_input',
      })
    }
  })
})

describe('one image', () => {
  it('is described without its owner or where it is kept', async () => {
    await harness.addImage('a')
    const response = await harness.send('GET', '/images/a')
    expect(await response.json()).toEqual({
      id: 'a',
      fileName: 'cat.png',
      mediaType: 'image/png',
      bytes: 10,
      width: 4,
      height: 3,
    })
  })

  it('is sent as it was uploaded, to be kept by the browser', async () => {
    await harness.addImage('a', 'cat.png', { bytes: 3 })
    harness.imageFiles.files.set('hash-a', Buffer.from('abc'))
    const response = await harness.send('GET', '/images/a/file')
    expect(await response.text()).toBe('abc')
    expect(response.headers.get('Content-Type')).toBe('image/png')
    expect(response.headers.get('Cache-Control')).toContain('immutable')
  })

  it('names what uses it', async () => {
    await harness.addImage('a')
    const made = await harness.send('POST', '/documents', {
      name: 'Poster',
      sourceId: 'a',
    })
    expect(made.status).toBe(201)
    const response = await harness.send('GET', '/images/a/usage')
    expect(await response.json()).toMatchObject([{ name: 'Poster' }])
  })

  it('has a caption and the text read in it, or waits for them', async () => {
    await harness.addImage('a')
    const caption = async () =>
      (await harness.send('GET', '/images/a/caption')).json()
    const text = async () =>
      (await harness.send('GET', '/images/a/text')).json()
    expect(await caption()).toMatchObject({ state: 'waiting', text: null })
    expect(await text()).toMatchObject({ state: 'waiting', text: null })

    await harness.captions.write('a', 'A cat', AT, null)
    await harness.texts.put('a', DEFAULT_SCRIPT, 'MEOW', AT)
    expect(await caption()).toEqual({
      sourceId: 'a',
      state: 'written',
      text: 'A cat',
      writtenBy: 'person',
      revision: AT,
    })
    expect(await text()).toEqual({ sourceId: 'a', state: 'read', text: 'MEOW' })
  })

  it('looks the same when it is someone else’s as when there is none', async () => {
    await addForBob('theirs')
    for (const id of ['theirs', 'none']) {
      for (const part of ['', '/file', '/usage', '/caption', '/text']) {
        expect(await refusal('GET', `/images/${id}${part}`)).toEqual(MISSING)
      }
    }
  })
})
