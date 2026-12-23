import { randomUUID } from 'node:crypto'
import { mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, test } from '@playwright/test'

import { E2E_R2 } from '../playwright.config.ts'
import { R2ObjectStorage } from '../src/server/storage/r2-object-storage.ts'

/**
 * What the app asks of file storage, on Cloudflare R2 itself. The unit tests
 * ask the same of a stand-in (r2-object-storage.test.ts), which cannot show
 * that R2 answers as it does.
 */
let storage: R2ObjectStorage
let directory: string

test.beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-r2-'))
  storage = new R2ObjectStorage(E2E_R2)
})

test.afterEach(async () => {
  storage.close()
  await rm(directory, { recursive: true, force: true })
})

test('R2 takes the settings, and keeps, finds, lists and removes files with their metadata', async () => {
  const prefix = `test-${randomUUID()}/`
  const names = ['a', 'b', 'c'].map((name) => `${prefix}${name}`)
  const [first = ''] = names
  const file = path.join(directory, 'in')
  const out = path.join(directory, 'out')
  await writeFile(file, 'pixels')
  try {
    for (const name of names) await storage.put(name, file, { size: '{"w":1}' })
    expect(await storage.has(first)).toBe(true)
    const found = await storage.fetch(first, out)
    expect(found?.metadata).toEqual({ size: '{"w":1}' })
    expect(Math.abs(Date.now() - (found?.modifiedMs ?? 0))).toBeLessThan(60_000)
    expect(await readFile(out, 'utf8')).toBe('pixels')
    const listed: string[] = []
    for await (const { key } of storage.list(prefix)) listed.push(key)
    expect(listed).toEqual(names)
    await storage.remove(first)
    await storage.remove(first)
    expect(await storage.has(first)).toBe(false)
  } finally {
    for (const name of names) await storage.remove(name)
  }
})

test('R2 makes a text only when there is none, which keeps a bucket to one database', async () => {
  const key = `test-${randomUUID()}`
  try {
    expect(await storage.readText(key)).toBeUndefined()
    expect(await storage.createText(key, 'one')).toBe(true)
    expect(await storage.createText(key, 'two')).toBe(false)
    expect(await storage.readText(key)).toBe('one')
    await storage.writeText(key, 'three')
    expect(await storage.readText(key)).toBe('three')
  } finally {
    await storage.remove(key)
  }
})

test('R2 finds nothing, and no file is left, for a key it does not have', async () => {
  const out = path.join(directory, 'out')
  expect(await storage.fetch(`test-${randomUUID()}`, out)).toBeUndefined()
  expect(await readdir(directory)).toEqual([])
})
