// @vitest-environment node
import { createHash } from 'node:crypto'
import {
  mkdir,
  mkdtemp,
  readFile,
  readdir,
  rm,
  writeFile,
} from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { gzipSync } from 'node:zlib'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { encodeLut, identityLut } from '@/features/luts/lut'
import {
  STANDARD_LUT_SIZE,
  packStandardLut,
  unpackStandardLut,
} from '@/features/luts/standard-lut'

import { DataIntegrityError } from '../errors'
import { bytesOf } from '../testing/fakes'
import { FileSourceStore } from './source-store'
import { StandardLutStore } from './standard-lut-store'

const PACKED = packStandardLut(identityLut(STANDARD_LUT_SIZE))
const ENCODED = encodeLut(unpackStandardLut(PACKED))
const HASH = createHash('sha256').update(ENCODED).digest('hex')

let root: string
let assets: string
let store: StandardLutStore

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'standard-lut-store-'))
  assets = path.join(root, 'assets')
  await mkdir(assets)
  await mkdir(path.join(root, 'data'))
  await writeFile(path.join(assets, `${HASH}.gz`), gzipSync(PACKED))
  store = new StandardLutStore(
    new FileSourceStore(path.join(root, 'data')),
    assets,
  )
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

async function read(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const parts: Buffer[] = []
  for await (const chunk of stream) parts.push(Buffer.from(chunk))
  return Buffer.concat(parts)
}

describe('StandardLutStore', () => {
  it('unpacks a shipped LUT when its path is first asked for', async () => {
    const file = store.pathOf(HASH)

    expect(new Uint8Array(await readFile(file))).toEqual(ENCODED)
    expect(await readdir(path.join(root, 'data'))).toEqual([HASH])
  })

  it('opens a shipped LUT', async () => {
    expect(new Uint8Array(await read(store.open(HASH)))).toEqual(ENCODED)
  })

  it('leaves every other file to the store it wraps', async () => {
    const staged = await store.stage(bytesOf('mine'), 100)
    await staged.commit()

    expect(String(await read(store.open(staged.contentHash)))).toBe('mine')
    expect((await store.list()).map(({ contentHash }) => contentHash)).toEqual([
      staged.contentHash,
    ])
    await store.remove(staged.contentHash)
    expect(await store.list()).toEqual([])
  })

  it('refuses a shipped file that does not match its name, and writes nothing', async () => {
    const other = identityLut(STANDARD_LUT_SIZE)
    other.values[0] = 1
    await writeFile(
      path.join(assets, `${HASH}.gz`),
      gzipSync(packStandardLut(other)),
    )

    expect(() => store.pathOf(HASH)).toThrow(DataIntegrityError)
    expect(await readdir(path.join(root, 'data'))).toEqual([])
  })
})
