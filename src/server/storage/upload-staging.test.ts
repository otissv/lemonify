// @vitest-environment node
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { mkdtemp, rm, symlink, utimes } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { LimitError } from '../errors.ts'
import { UploadStaging } from './upload-staging.ts'

const SHA_OF_HELLO =
  '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824'
const HOUR_MS = 3_600_000

let root: string
let staging: UploadStaging

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'lemonify-staging-'))
  staging = new UploadStaging(root)
})

afterEach(() => rm(root, { recursive: true, force: true }))

async function* chunks(...parts: string[]): AsyncGenerator<Uint8Array> {
  for (const part of parts) yield new TextEncoder().encode(part)
}

function incoming(): string[] {
  const folder = path.join(root, '.incoming')
  return existsSync(folder) ? readdirSync(folder) : []
}

describe('UploadStaging', () => {
  it('stages a large image without piling up listeners on the file it writes', async () => {
    const warnings: Error[] = []
    const collect = (warning: Error): void => {
      warnings.push(warning)
    }
    process.on('warning', collect)
    async function* large(): AsyncGenerator<Uint8Array> {
      for (let index = 0; index < 40; index++) yield new Uint8Array(256 * 1024)
    }
    try {
      const staged = await staging.stage(large(), 1e9)
      await new Promise((resolve) => setImmediate(resolve))
      expect(staged.bytes).toBe(40 * 256 * 1024)
      expect(warnings.map(({ name }) => name)).not.toContain(
        'MaxListenersExceededWarning',
      )
    } finally {
      process.off('warning', collect)
    }
  })

  it('hashes and counts the bytes, across chunks', async () => {
    const staged = await staging.stage(chunks('hel', 'lo'), 1000)
    expect(staged.contentHash).toBe(SHA_OF_HELLO)
    expect(staged.bytes).toBe(5)
    expect(readFileSync(staged.path, 'utf8')).toBe('hello')
  })

  it('throws a discarded upload away', async () => {
    const staged = await staging.stage(chunks('hello'), 1000)
    await staged.discard()
    expect(incoming()).toEqual([])
  })

  it('refuses an upload over the limit and leaves no partial file', async () => {
    await expect(staging.stage(chunks('12345', '67890'), 8)).rejects.toThrow(
      LimitError,
    )
    expect(incoming()).toEqual([])
  })

  it('clears away what was started long ago and never finished, and nothing newer', async () => {
    await staging.removeStaleUploads(HOUR_MS, Date.now())
    const old = await staging.stage(chunks('old'), 1000)
    const fresh = await staging.stage(chunks('new'), 1000)
    const then = new Date(Date.now() - 2 * HOUR_MS)
    await utimes(old.path, then, then)
    await staging.removeStaleUploads(HOUR_MS, Date.now())
    expect(incoming()).toEqual([path.basename(fresh.path)])
  })

  it('clears the rest when an upload ends while it looks', async () => {
    const old = await staging.stage(chunks('old'), 1000)
    const then = new Date(Date.now() - 2 * HOUR_MS)
    await utimes(old.path, then, then)
    // Listed in the folder, with no file behind it, as one that has just gone.
    const gone = path.join(root, '.incoming', '0.partial')
    await symlink(path.join(root, 'gone'), gone)

    await staging.removeStaleUploads(HOUR_MS, Date.now())

    expect(incoming()).toEqual(['0.partial'])
  })
})
