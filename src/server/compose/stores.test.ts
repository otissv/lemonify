// @vitest-environment node
import { existsSync } from 'node:fs'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  utimes,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { loadConfig } from '../config/config.ts'
import type { Config } from '../config/config.ts'
import { NotFoundError } from '../errors.ts'
import { RENDER_LIFE_MS } from '../storage/cloud-render-store.ts'
import { r2Environment } from '../storage/r2-config.ts'
import { bytesOf, sha256 } from '../testing/fakes.ts'
import { startStandInS3 } from '../testing/stand-in-s3.ts'
import type { StandInS3 } from '../testing/stand-in-s3.ts'
import { RenderKind } from '../tools/render-store.ts'
import { STANDARD_CATALOGUE } from '../tools/standard-catalogue.ts'
import { prepareDataDirectories } from './database.ts'
import { buildStores } from './stores.ts'
import type { Stores } from './stores.ts'

const KEY = 'a'.repeat(64)
const DAY_MS = 86_400_000
const HOUR_MS = 3_600_000

let root: string
let s3: StandInS3
const open: Stores[] = []

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'lemonify-stores-'))
  s3 = await startStandInS3()
})

afterEach(async () => {
  for (const stores of open.splice(0)) stores.close()
  await s3.close()
  await rm(root, { recursive: true, force: true })
})

function configOf(server: string, settings: Partial<Config> = {}): Config {
  const config = loadConfig(
    {
      POSTGRES_HOST: 'none',
      POSTGRES_PORT: '1',
      POSTGRES_USER: 'none',
      POSTGRES_PASSWORD: 'none',
      POSTGRES_DATABASE: 'none',
      POSTGRES_SCHEMA: 'public',
      LEMONIFY_DATA_DIR: path.join(root, server),
      ...r2Environment(s3.config),
    },
    2,
  )
  return { ...config, ...settings }
}

function onServer(server: string, settings: Partial<Config> = {}): Stores {
  const config = configOf(server, settings)
  prepareDataDirectories(config)
  const stores = buildStores(config)
  open.push(stores)
  return stores
}

async function upload(stores: Stores, text: string): Promise<string> {
  const staged = await stores.sources.stage(bytesOf(text), 1000)
  await staged.commit()
  return staged.contentHash
}

async function unused(): Promise<boolean> {
  return false
}

async function render(
  stores: Stores,
  kind: RenderKind,
  text: string,
): Promise<string> {
  const target = await stores.renders.reserve(kind, KEY)
  await writeFile(target.partial, text)
  return stores.renders.commit(target, { width: 4, height: 3 })
}

async function read(stream: AsyncIterable<unknown>): Promise<string> {
  const parts: Buffer[] = []
  for await (const part of stream) parts.push(Buffer.from(part as Uint8Array))
  return Buffer.concat(parts).toString()
}

describe('the stores', () => {
  let stores: Stores

  beforeEach(() => {
    stores = onServer('one')
  })

  it('keep every kind of file in the bucket, so the data folder can be deleted at any time', async () => {
    const hash = await upload(stores, 'hello')
    const staged = await stores.luts.stage(bytesOf('lut'), 1000)
    await staged.commit()
    const file = path.join(root, 'result')
    await writeFile(file, 'result')
    await stores.results.keep(file, KEY)
    await render(stores, RenderKind.Preview, 'webp')
    expect([...s3.objects.keys()].sort()).toEqual([
      `luts/${staged.contentHash}`,
      `renders/preview/${KEY}`,
      `results/${KEY}`,
      `sources/${hash}`,
    ])

    await rm(path.join(root, 'one'), { recursive: true })

    expect(await read(await stores.sources.open(hash))).toBe('hello')
    expect(await read(await stores.luts.open(staged.contentHash))).toBe('lut')
    expect(await read(await stores.results.open(KEY))).toBe('result')
    const found = await stores.renders.find(RenderKind.Preview, KEY)
    expect(await readFile(found ?? '', 'utf8')).toBe('webp')
  })

  it('keep an upload under its hash, once, and give it back', async () => {
    const hash = await upload(stores, 'hello')
    expect(await upload(stores, 'hello')).toBe(hash)
    expect(hash).toBe(sha256('hello'))
    expect(await readFile(await stores.sources.pathOf(hash), 'utf8')).toBe(
      'hello',
    )
    expect(await read(await stores.sources.open(hash))).toBe('hello')
    const [listed, ...more] = await stores.sources.list()
    expect(more).toEqual([])
    expect(listed?.contentHash).toBe(hash)
    expect(await stores.sources.removeUnused(hash, unused)).toBe(true)
    expect(await stores.sources.list()).toEqual([])
    await expect(stores.sources.pathOf(hash)).rejects.toThrow(NotFoundError)
  })

  it('keep nothing of an upload that is thrown away', async () => {
    const staged = await stores.sources.stage(bytesOf('hello'), 1000)
    await staged.discard()
    expect(existsSync(staged.path)).toBe(false)
    expect(await stores.sources.list()).toEqual([])
  })

  it('keep the first result of a key, and drop the next', async () => {
    const file = path.join(root, 'result')
    for (const text of ['first', 'second']) {
      await writeFile(file, text)
      await stores.results.keep(file, KEY)
      expect(existsSync(file)).toBe(false)
    }
    expect(await stores.results.has(KEY)).toBe(true)
    expect(await stores.results.has('b'.repeat(64))).toBe(false)
    expect(await read(await stores.results.open(KEY))).toBe('first')
    expect((await stores.results.list()).map(({ key }) => key)).toEqual([KEY])
    expect(await stores.results.removeUnused(KEY, unused)).toBe(true)
    expect(await stores.results.has(KEY)).toBe(false)
  })

  it('keep a render with its size', async () => {
    const { renders } = stores
    expect(await renders.find(RenderKind.Preview, KEY)).toBeUndefined()
    const file = await render(stores, RenderKind.Preview, 'webp')
    expect(await renders.find(RenderKind.Preview, KEY)).toBe(file)
    expect(await renders.size(RenderKind.Preview, KEY)).toEqual({
      width: 4,
      height: 3,
    })
    expect(await read(renders.open(RenderKind.Preview, KEY))).toBe('webp')
    expect(await renders.find(RenderKind.Thumbnail, KEY)).toBeUndefined()
  })

  it('unpack a standard LUT where the engine can read it', async () => {
    const [lut] = STANDARD_CATALOGUE.luts
    if (lut === undefined) throw new Error('No LUT is shipped.')
    const bytes = await readFile(await stores.luts.pathOf(lut.contentHash))
    expect(bytes.byteLength).toBe(lut.bytes)
  })

  it('refuse a name that could point outside them', async () => {
    await expect(stores.sources.pathOf('../x')).rejects.toThrow(TypeError)
    await expect(stores.results.pathOf('../x')).rejects.toThrow(TypeError)
    await expect(
      stores.renders.find(RenderKind.Preview, '../x'),
    ).rejects.toThrow(TypeError)
  })
})

describe('removing a file nothing uses', () => {
  it('leaves one that is used', async () => {
    const stores = onServer('one')
    const hash = await upload(stores, 'hello')

    expect(await stores.sources.removeUnused(hash, async () => true)).toBe(
      false,
    )

    expect(s3.objects.has(`sources/${hash}`)).toBe(true)
  })

  it('puts it back when another server came to use it meanwhile', async () => {
    const [one, two] = [onServer('one'), onServer('two')]
    const hash = await upload(one, 'hello')
    let checks = 0

    const removed = await two.sources.removeUnused(hash, async () => {
      checks += 1
      return checks > 1
    })

    expect(removed).toBe(false)
    expect(s3.objects.get(`sources/${hash}`)?.bytes.toString()).toBe('hello')
    expect(await read(await two.sources.open(hash))).toBe('hello')
    expect(await readdir(path.join(root, 'two', 'sources'))).toEqual([hash])
  })

  it('is no trouble when another server removed it first', async () => {
    expect(await onServer('one').sources.removeUnused(KEY, unused)).toBe(false)
  })
})

describe('two servers', () => {
  it('find each other’s images, results and renders', async () => {
    const [one, two] = [onServer('one'), onServer('two')]
    const hash = await upload(one, 'hello')
    const file = path.join(root, 'result')
    await writeFile(file, 'result')
    await one.results.keep(file, KEY)
    await render(one, RenderKind.PreviewTiles, 'tiles')

    expect(await read(await two.sources.open(hash))).toBe('hello')
    expect(await two.results.has(KEY)).toBe(true)
    expect(await read(await two.results.open(KEY))).toBe('result')
    const found = await two.renders.find(RenderKind.PreviewTiles, KEY)
    expect(await readFile(found ?? '', 'utf8')).toBe('tiles')
    expect(await two.renders.size(RenderKind.PreviewTiles, KEY)).toEqual({
      width: 4,
      height: 3,
    })
  })

  it('fetch a file once, however many ask for it, and read their own copy after', async () => {
    const hash = await upload(onServer('one'), 'hello')
    await render(onServer('one'), RenderKind.PreviewCopy, 'tiles')
    const two = onServer('two')
    s3.requests.length = 0
    await Promise.all([1, 2, 3].map(() => two.sources.pathOf(hash)))
    await Promise.all(
      [1, 2, 3].map(() => two.renders.find(RenderKind.PreviewCopy, KEY)),
    )
    await two.sources.pathOf(hash)
    await two.renders.find(RenderKind.PreviewCopy, KEY)
    expect(s3.requests).toEqual([
      `GET sources/${hash}`,
      `GET renders/preview-copy/${KEY}`,
    ])
  })

  it('say a file that is gone is gone', async () => {
    await expect(onServer('one').sources.pathOf(KEY)).rejects.toThrow(
      NotFoundError,
    )
  })

  it('keep what only the engine reads to themselves', async () => {
    await render(onServer('one'), RenderKind.PaintCheckpoint, 'paint')
    expect([...s3.objects.keys()]).toEqual([])
  })
})

describe('the room copies take', () => {
  async function age(file: string, ms: number): Promise<void> {
    const then = new Date(Date.now() - ms)
    await utimes(file, then, then)
  }

  async function copy(name: string, ms: number): Promise<string> {
    const folder = path.join(root, 'one', 'sources')
    await mkdir(folder, { recursive: true })
    const file = path.join(folder, name.repeat(64))
    await writeFile(file, 'x'.repeat(100))
    await age(file, ms)
    return file
  }

  it('is made by dropping the least recently used, never one used in the last hour', async () => {
    const oldest = await copy('1', 5 * HOUR_MS)
    const older = await copy('2', 4 * HOUR_MS)
    const recent = await copy('3', HOUR_MS / 2)
    await upload(onServer('one', { fileCacheBytes: 210 }), 'hello')
    expect([oldest, older, recent].map((file) => existsSync(file))).toEqual([
      false,
      true,
      true,
    ])
  })

  it('is given back after a week unused, so a deleted image does not stay', async () => {
    const forgotten = await copy('1', 8 * DAY_MS)
    await upload(onServer('one'), 'hello')
    expect(existsSync(forgotten)).toBe(false)
    expect(await readdir(path.join(root, 'one', 'sources'))).toContain(
      sha256('hello'),
    )
  })
})

describe('renders', () => {
  it('go a month after they were made', async () => {
    const stores = onServer('one')
    await render(stores, RenderKind.Preview, 'webp')
    await stores.renders.removeOld()
    expect(s3.objects.size).toBe(1)
    for (const kept of s3.objects.values()) {
      kept.modified = new Date(Date.now() - RENDER_LIFE_MS - DAY_MS)
    }
    await stores.renders.removeOld()
    expect(s3.objects.size).toBe(0)
  })

  it('are asked for again once this server’s copy is nearly as old, so none is shown that other servers cannot find', async () => {
    const stores = onServer('one')
    const file = await render(stores, RenderKind.Preview, 'webp')
    const then = new Date(Date.now() - RENDER_LIFE_MS + DAY_MS)
    await utimes(`${file}.shared`, then, then)
    s3.objects.clear()
    expect(await stores.renders.find(RenderKind.Preview, KEY)).toBeUndefined()
  })
})
