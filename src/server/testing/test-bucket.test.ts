import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { expect, it } from 'vitest'

import { R2ObjectStorage } from '../storage/r2-object-storage.ts'
import { createTestBucket } from './test-bucket.ts'

it('gives each test a bucket no other test sees, gone once it is closed', async () => {
  const folder = await mkdtemp(path.join(tmpdir(), 'lemonify-bucket-'))
  const [mine, theirs] = [createTestBucket(), createTestBucket()]
  const storage = new R2ObjectStorage(mine.config)
  const other = new R2ObjectStorage(theirs.config)
  try {
    const file = path.join(folder, 'a')
    await writeFile(file, 'pixels')
    await storage.put('sources/a', file)
    await storage.fetch('sources/a', path.join(folder, 'b'))
    expect(await readFile(path.join(folder, 'b'), 'utf8')).toBe('pixels')
    expect(await other.has('sources/a')).toBe(false)
    await mine.close()
    expect(await storage.has('sources/a')).toBe(false)
  } finally {
    storage.close()
    other.close()
    await mine.close()
    await theirs.close()
    await rm(folder, { recursive: true, force: true })
  }
})
