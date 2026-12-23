// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, expect, it } from 'vitest'

import { contentKey } from './result-store.ts'

let root: string

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'lemonify-results-'))
})

afterEach(() => rm(root, { recursive: true, force: true }))

it('names a file by the hash of its content', async () => {
  const file = path.join(root, 'hello.txt')
  await writeFile(file, 'hello')
  expect(await contentKey(file)).toBe(
    '2cf24dba5fb0a30e26e83b2ac5b9e29e1b161e5c1fa7425e73043362938b9824',
  )
})
