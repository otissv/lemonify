// @vitest-environment node
import { afterAll, beforeEach, describe, expect, it } from 'vitest'

import { apiContract } from '@/features/api/contract'
import { parseCube, writeCube } from '@/features/luts/cube-file'
import { decodeLut, identityLut } from '@/features/luts/lut'
import { createLutStep } from '@/features/luts/lut-step'
import type { LutPage, LutSummary } from '@/features/luts/lut.schema'

import { seedStandardLuts } from '../dao/memory/standard-luts.ts'
import type { Actor } from '../domain/actor.ts'
import { API_URL, ApiHarness } from '../testing/api-harness.ts'

const ANN: Actor = { userId: 'ann', name: 'Ann' }
const BOB: Actor = { userId: 'bob', name: 'Bob' }
const MISSING = { status: 404, code: 'not_found' }
const INVALID = { status: 422, code: 'invalid_input' }

const answered = new Set<string>()
let harness: ApiHarness

beforeEach(async () => {
  harness = await ApiHarness.start(answered)
})

afterAll(() => {
  expect(harness.api.untried(apiContract.luts)).toEqual([])
})

async function send(
  body: string,
  headers: Record<string, string>,
): Promise<Response> {
  return harness.handle(
    new Request(`${API_URL}/luts`, { method: 'POST', headers, body }),
  )
}

/** Imports a LUT of its own size, so no two are the same one. */
async function imported(name: string, size: number): Promise<LutSummary> {
  const response = await send(writeCube(identityLut(size), 'test'), {
    'X-File-Name': encodeURIComponent(name),
  })
  expect(response.status).toBe(201)
  return response.json()
}

async function importedByBob(size: number): Promise<LutSummary> {
  harness.actor = BOB
  const lut = await imported('theirs.cube', size)
  harness.actor = ANN
  return lut
}

async function page(address: string): Promise<LutPage> {
  const response = await harness.send('GET', address)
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

const namesOf = ({ items }: LutPage): string[] => items.map(({ name }) => name)

describe('the list of LUTs', () => {
  it('gives a page of the person’s own that a search finds, and the pages beside it', async () => {
    await imported('Film 10.cube', 2)
    await imported('film 2.cube', 3)
    await imported('Cold.cube', 4)
    await importedByBob(5)

    const query = '/luts?q=film&sort=name&limit=1'
    const first = await page(query)
    expect(namesOf(first)).toEqual(['film 2'])
    expect(first).toMatchObject({ total: 2, previous: null })
    const second = await page(`${query}&after=${first.next}`)
    expect(namesOf(second)).toEqual(['Film 10'])
    expect(second.next).toBeNull()
    expect(await page(`${query}&before=${second.previous}`)).toEqual(first)
    expect((await page('/luts')).total).toBe(3)
  })

  it('refuses an order there is not, and a cursor of another search', async () => {
    await imported('a.cube', 2)
    await imported('b.cube', 3)
    expect(await refusal('GET', '/luts?sort=largest')).toEqual(INVALID)
    const { next } = await page('/luts?limit=1')
    expect(await refusal('GET', `/luts?q=a&after=${next}`)).toMatchObject({
      code: 'invalid_cursor',
    })
  })
})

describe('importing a LUT', () => {
  it('adds it once, named after its file, however often it is sent', async () => {
    const lut = await imported('Café.cube', 2)
    expect(lut).toMatchObject({ name: 'Café', dimension: 3, size: 2 })
    expect(lut).not.toHaveProperty('contentHash')
    expect(await imported('again.cube', 2)).toEqual(lut)
    expect((await page('/luts')).items).toEqual([lut])
    expect(harness.changes.eventsFor('ann')).toEqual([{ type: 'luts.changed' }])
  })

  it('counts against the limit of uploads', async () => {
    const response = await send(writeCube(identityLut(2), 'test'), {
      'X-File-Name': 'a.cube',
    })
    expect(response.headers.get('RateLimit')).toContain('"upload"')
  })

  it('refuses what is not a LUT, one without a name and one that is too large', async () => {
    const named = { 'X-File-Name': 'a.cube' }
    const codeOf = async (response: Response) => (await response.json()).code
    expect(await codeOf(await send('hello', named))).toBe('invalid_input')
    const cube = writeCube(identityLut(2), 'test')
    expect(await codeOf(await send(cube, {}))).toBe('unreadable_request')
    harness = await ApiHarness.start(answered, { uploadByteLimit: 5 })
    expect(await codeOf(await send(cube, named))).toBe('limit_reached')
    expect((await page('/luts')).total).toBe(0)
  })
})

describe('the standard LUTs', () => {
  beforeEach(() => {
    seedStandardLuts(harness.store)
  })

  it('are the same for everyone, a page at a time, by category and search', async () => {
    await imported('mine.cube', 2)
    const all = await page('/luts/standard?limit=1')
    const cinematic = await page('/luts/standard?category=cinematic&limit=2')
    expect(cinematic.total).toBeLessThan(all.total)
    expect(cinematic.items).toHaveLength(2)
    for (const lut of cinematic.items) expect(lut.category).toBe('cinematic')
    const [first] = cinematic.items
    const searched = await page(
      `/luts/standard?q=${encodeURIComponent(first?.name ?? '')}`,
    )
    expect(searched.items).toContainEqual(first)
    const last = await page('/luts/standard?sort=name_descending&limit=1')
    expect(last.items).not.toEqual(all.items)
    harness.actor = BOB
    expect(await page('/luts/standard?limit=1')).toEqual(all)
  })

  it('refuse a category there is not, and a cursor of another category', async () => {
    expect(await refusal('GET', '/luts/standard?category=nope')).toEqual(
      INVALID,
    )
    const { next } = await page('/luts/standard?category=cinematic&limit=1')
    expect(
      await refusal('GET', `/luts/standard?category=color-moods&after=${next}`),
    ).toMatchObject({ code: 'invalid_cursor' })
  })

  it('are filed under categories, each with its subcategories', async () => {
    const response = await harness.send('GET', '/luts/categories')
    expect(await response.json()).toContainEqual(
      expect.objectContaining({
        id: 'cinematic',
        label: 'Cinematic',
        subcategories: expect.arrayContaining([{ id: 'warm', label: 'Warm' }]),
      }),
    )
  })
})

describe('LUTs looked up by id', () => {
  it('are the person’s own and standard ones, without those that are missing or someone else’s', async () => {
    seedStandardLuts(harness.store)
    const [shipped] = (await page('/luts/standard?limit=1')).items
    const mine = await imported('mine.cube', 2)
    const theirs = await importedByBob(3)
    const ids = [mine.id, theirs.id, 'none', shipped?.id].join(',')
    const response = await harness.send('GET', `/luts/look-up?ids=${ids}`)
    expect(await response.json()).toEqual([mine, shipped])
  })

  it('are refused without ids, and when they are too many', async () => {
    const many = Array.from({ length: 101 }, (_, index) => `l${index}`)
    for (const ids of ['', many.join(',')]) {
      expect(await refusal('GET', `/luts/look-up?ids=${ids}`)).toEqual(INVALID)
    }
  })
})

describe('deleting LUTs', () => {
  async function gradeWith(lutId: string): Promise<void> {
    const made = await harness.send('POST', '/documents', {
      name: 'Poster',
      canvas: { width: 20, height: 10 },
    })
    expect(made.status).toBe(201)
    const { id, revision } = await made.json()
    const changed = await harness.send('POST', `/documents/${id}/changes`, {
      revision,
      change: { type: 'add-step', step: createLutStep(lutId), index: 0 },
    })
    expect(changed.status).toBe(200)
  }

  it('takes those named, and says why each other one was left', async () => {
    seedStandardLuts(harness.store)
    const [shipped] = (await page('/luts/standard?limit=1')).items
    const used = await imported('used.cube', 2)
    const free = await imported('free.cube', 3)
    const theirs = await importedByBob(4)
    await gradeWith(used.id)

    const response = await harness.send('POST', '/luts/delete', {
      ids: [used.id, free.id, theirs.id, shipped?.id],
    })
    expect(response.status).toBe(200)
    expect(await response.json()).toMatchObject({
      deleted: 1,
      refused: 3,
      refusals: [
        { id: used.id, name: 'used', because: 'lut_in_use' },
        { id: theirs.id, name: null, because: 'not_found' },
        { id: shipped?.id, name: shipped?.name, because: 'standard_lut' },
      ],
    })
    expect((await page('/luts')).items).toEqual([used])
    const usage = await harness.send('GET', `/luts/${used.id}/usage`)
    expect(await usage.json()).toMatchObject([
      { kind: 'document', name: 'Poster' },
    ])
  })

  it('takes all a search finds, unless they are not as many as were seen', async () => {
    await imported('warm.cube', 2)
    await imported('cold.cube', 3)
    const theirs = await importedByBob(4)
    const warm = { all: true, q: 'warm' }
    expect(
      await refusal('POST', '/luts/delete', { ...warm, count: 2 }),
    ).toEqual({ status: 409, code: 'selection_changed' })
    expect((await page('/luts')).total).toBe(2)
    await harness.send('POST', '/luts/delete', { ...warm, count: 1 })
    expect(namesOf(await page('/luts'))).toEqual(['cold'])
    await harness.send('POST', '/luts/delete', { all: true })
    expect((await page('/luts')).total).toBe(0)
    expect(await harness.luts.findById(theirs.id)).not.toBeNull()
  })

  it('refuses to guess what was meant', async () => {
    for (const body of [{}, { ids: [] }, { all: false }, { q: 'warm' }]) {
      expect(await refusal('POST', '/luts/delete', body)).toEqual(INVALID)
    }
  })
})

describe('a LUT as a file', () => {
  it('is what the drawing engines read, to be kept by the browser', async () => {
    const { id, bytes } = await imported('a.cube', 5)
    const response = await harness.send('GET', `/luts/${id}/file`)
    expect(response.headers.get('Cache-Control')).toContain('immutable')
    expect(response.headers.get('Content-Disposition')).toBeNull()
    expect(response.headers.get('RateLimit')).toContain('"picture"')
    const stored = new Uint8Array(await response.arrayBuffer())
    expect(stored).toHaveLength(bytes)
    expect(decodeLut(stored)).toEqual(identityLut(5))
  })

  it('is saved under its name as a cube file or a Hald PNG', async () => {
    const { id } = await imported('Café.cube', 4)
    const cube = await harness.send('GET', `/luts/${id}/file?format=cube`)
    expect(cube.headers.get('Content-Disposition')).toContain('Caf%C3%A9.cube')
    expect(cube.headers.get('Cache-Control')).not.toContain('immutable')
    expect(parseCube(await cube.text()).size).toBe(4)
    const hald = await harness.send('GET', `/luts/${id}/file?format=hald`)
    expect(hald.headers.get('Content-Type')).toBe('image/png')
  })

  it('refuses a format there is not, and a Hald PNG of a grid it cannot hold', async () => {
    const { id } = await imported('a.cube', 3)
    for (const format of ['3dl', 'hald']) {
      expect(await refusal('GET', `/luts/${id}/file?format=${format}`)).toEqual(
        INVALID,
      )
    }
  })

  it('looks the same when it is someone else’s as when there is none', async () => {
    const theirs = await importedByBob(2)
    for (const id of [theirs.id, 'none']) {
      for (const part of ['/file', '/file?format=cube', '/usage']) {
        expect(await refusal('GET', `/luts/${id}${part}`)).toEqual(MISSING)
      }
    }
  })
})
