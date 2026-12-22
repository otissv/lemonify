// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { readEnvironment } from '../config/environment.ts'
import { UnavailableError } from '../errors.ts'
import { startStandInS3 } from '../testing/stand-in-s3.ts'
import { r2Config } from './r2-config.ts'
import type { R2Config } from './r2-config.ts'
import { R2ObjectStorage } from './r2-object-storage.ts'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-r2-'))
})

afterEach(() => rm(directory, { recursive: true, force: true }))

/** A bucket kept for tests, to run these on the real R2; they are skipped without one. */
function realBucket(): R2Config | null {
  const env = readEnvironment()
  return r2Config({
    R2_ACCOUNT_ID: env.R2_TEST_ACCOUNT_ID,
    R2_ACCESS_KEY_ID: env.R2_TEST_ACCESS_KEY_ID,
    R2_SECRET_ACCESS_KEY: env.R2_TEST_SECRET_ACCESS_KEY,
    R2_BUCKET: env.R2_TEST_BUCKET,
    R2_ENDPOINT: env.R2_TEST_ENDPOINT,
  })
}

async function standIn() {
  const server = await startStandInS3()
  return { config: server.config, close: () => server.close() }
}

async function real() {
  const config = realBucket()
  if (config === null) throw new Error('No test bucket is set.')
  return { config, close: async () => {} }
}

describe.each([
  { name: 'a stand-in', start: standIn, skip: false },
  { name: 'the R2 test bucket', start: real, skip: realBucket() === null },
])('R2ObjectStorage on $name', ({ start, skip }) => {
  it.skipIf(skip)(
    'keeps, finds, lists and removes files with their metadata',
    async () => {
      const { config, close } = await start()
      const storage = new R2ObjectStorage(config)
      const prefix = `test-${randomUUID()}/`
      const file = path.join(directory, 'in')
      const out = path.join(directory, 'out')
      await writeFile(file, 'pixels')
      const names = ['a', 'b', 'c'].map((name) => `${prefix}${name}`)
      try {
        for (const name of names)
          await storage.put(name, file, { size: '{"w":1}' })
        const [first = ''] = names
        expect(await storage.has(first)).toBe(true)
        const found = await storage.fetch(first, out)
        expect(found?.metadata).toEqual({ size: '{"w":1}' })
        expect(Math.abs(Date.now() - (found?.modifiedMs ?? 0))).toBeLessThan(
          60_000,
        )
        expect(await readFile(out, 'utf8')).toBe('pixels')
        const listed: string[] = []
        for await (const { key } of storage.list(prefix)) listed.push(key)
        expect(listed).toEqual(names)
        await storage.remove(first)
        await storage.remove(first)
        expect(await storage.has(first)).toBe(false)
      } finally {
        for (const name of names) await storage.remove(name)
        storage.close()
        await close()
      }
    },
  )

  it.skipIf(skip)(
    'finds nothing, and leaves no file, for a key it has not',
    async () => {
      const { config, close } = await start()
      const storage = new R2ObjectStorage(config)
      const out = path.join(directory, 'out')
      expect(await storage.fetch(`test-${randomUUID()}`, out)).toBeUndefined()
      expect(await readdir(directory)).toEqual([])
      storage.close()
      await close()
    },
  )
})

describe('R2ObjectStorage that cannot be reached', () => {
  it('says the storage is unavailable, not that the file is missing', async () => {
    const { config, close } = await standIn()
    await close()
    const storage = new R2ObjectStorage(config)
    await expect(storage.has('a')).rejects.toThrow(UnavailableError)
    await expect(
      storage.fetch('a', path.join(directory, 'out')),
    ).rejects.toThrow(UnavailableError)
    expect(await readdir(directory)).toEqual([])
    storage.close()
  })
})
