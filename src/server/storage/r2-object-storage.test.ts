// @vitest-environment node
import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { UnavailableError } from '../errors.ts'
import { startStandInS3 } from '../testing/stand-in-s3.ts'
import { R2ObjectStorage } from './r2-object-storage.ts'

let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-r2-'))
})

afterEach(() => rm(directory, { recursive: true, force: true }))

async function standIn() {
  const server = await startStandInS3()
  return { config: server.config, close: () => server.close() }
}

/** Real R2 is asked the same by the end-to-end run (e2e/r2.spec.ts). */
describe('R2ObjectStorage', () => {
  it('keeps, finds, lists and removes files with their metadata', async () => {
    const { config, close } = await standIn()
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
  })

  it('finds nothing, and leaves no file, for a key it has not', async () => {
    const { config, close } = await standIn()
    const storage = new R2ObjectStorage(config)
    const out = path.join(directory, 'out')
    expect(await storage.fetch(`test-${randomUUID()}`, out)).toBeUndefined()
    expect(await readdir(directory)).toEqual([])
    storage.close()
    await close()
  })
})

describe('small texts', () => {
  it('are written, made only when there is none, and read back', async () => {
    const { config, close } = await standIn()
    const storage = new R2ObjectStorage(config)
    try {
      expect(await storage.readText('mark')).toBeUndefined()
      expect(await storage.createText('mark', 'one')).toBe(true)
      expect(await storage.createText('mark', 'two')).toBe(false)
      expect(await storage.readText('mark')).toBe('one')
      await storage.writeText('mark', 'three')
      expect(await storage.readText('mark')).toBe('three')
    } finally {
      storage.close()
      await close()
    }
  })
})

describe('R2 that is briefly unwell', () => {
  it('is sent the whole file again, and asked again for one', async () => {
    const server = await startStandInS3()
    const storage = new R2ObjectStorage(server.config)
    const file = path.join(directory, 'in')
    const out = path.join(directory, 'out')
    await writeFile(file, 'pixels')
    try {
      server.failures.next = 2
      await storage.put('a', file, { size: '1' })
      expect(server.objects.get('a')?.bytes.toString()).toBe('pixels')

      server.failures.next = 2
      expect((await storage.fetch('a', out))?.metadata).toEqual({ size: '1' })
      expect(await readFile(out, 'utf8')).toBe('pixels')

      server.failures.cut = 2
      await storage.fetch('a', out)
      expect(await readFile(out, 'utf8')).toBe('pixels')
    } finally {
      storage.close()
      await server.close()
    }
  })

  it('is given up in the end, and leaves no file', async () => {
    const server = await startStandInS3()
    const storage = new R2ObjectStorage(server.config)
    const file = path.join(directory, 'in')
    await writeFile(file, 'pixels')
    try {
      server.failures.next = 100
      await expect(storage.put('a', file)).rejects.toThrow(UnavailableError)
      await expect(
        storage.fetch('a', path.join(directory, 'out')),
      ).rejects.toThrow(UnavailableError)
      expect(server.objects.size).toBe(0)
      expect(await readdir(directory)).toEqual(['in'])
    } finally {
      storage.close()
      await server.close()
    }
  }, 30_000)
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
