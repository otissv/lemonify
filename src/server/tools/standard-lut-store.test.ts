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

import { decodeLut, encodeLut, identityLut } from '@/features/luts/lut'
import type { Lut } from '@/features/luts/lut'

import { DataIntegrityError } from '../errors'
import { bytesOf } from '../testing/fakes'
import { testSourceStore } from '../testing/test-source-store'
import { StandardLutStore } from './standard-lut-store'

const hashOf = (bytes: Uint8Array): string =>
  createHash('sha256').update(bytes).digest('hex')

const ENCODED = encodeLut(identityLut(17))
const HASH = hashOf(ENCODED)
const FILE = 'q-ddl/identity.lut.gz'

let root: string
let assets: string
let store: StandardLutStore

beforeEach(async () => {
  root = await mkdtemp(path.join(tmpdir(), 'standard-lut-store-'))
  assets = path.join(root, 'assets')
  await mkdir(assets)
  await mkdir(path.join(root, 'data'))
  await mkdir(path.join(assets, 'q-ddl'))
  await writeFile(path.join(assets, FILE), gzipSync(ENCODED))
  store = shipping(HASH)
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

/** A store that ships the LUT of this hash in the test file. */
function shipping(contentHash: string): StandardLutStore {
  return new StandardLutStore(
    testSourceStore(path.join(root, 'data')),
    assets,
    new Map([[contentHash, FILE]]),
    path.join(root, 'data'),
  )
}

async function read(stream: NodeJS.ReadableStream): Promise<Buffer> {
  const parts: Buffer[] = []
  for await (const chunk of stream) parts.push(Buffer.from(chunk))
  return Buffer.concat(parts)
}

describe('StandardLutStore', () => {
  it('unpacks a shipped LUT when its path is first asked for', async () => {
    const file = await store.pathOf(HASH)

    expect(new Uint8Array(await readFile(file))).toEqual(ENCODED)
    expect(await readdir(path.join(root, 'data'))).toEqual([HASH])
  })

  it.each<[string, Lut]>([
    ['a 3D LUT of 33 points', identityLut(33)],
    [
      'a 1D LUT on its own domain, with values outside 0 to 1',
      {
        dimension: 1,
        size: 2,
        domainMin: [-1, -1, -1],
        domainMax: [2, 2, 2],
        values: new Float32Array([-0.5, 0, 0.1, 1, 1.5, 2]),
      },
    ],
  ])('ships %s unchanged', async (_, lut) => {
    const encoded = encodeLut(lut)
    await writeFile(path.join(assets, FILE), gzipSync(encoded))
    store = shipping(hashOf(encoded))

    const file = await store.pathOf(hashOf(encoded))

    expect(decodeLut(await readFile(file))).toEqual(lut)
  })

  it('opens a shipped LUT', async () => {
    expect(new Uint8Array(await read(await store.open(HASH)))).toEqual(ENCODED)
  })

  it('leaves every other file to the store it wraps', async () => {
    const staged = await store.stage(bytesOf('mine'), 100)
    await staged.commit()

    expect(String(await read(await store.open(staged.contentHash)))).toBe(
      'mine',
    )
    expect((await store.list()).map(({ contentHash }) => contentHash)).toEqual([
      staged.contentHash,
    ])
    await store.removeUnused(staged.contentHash, async () => false)
    expect(await store.list()).toEqual([])
  })

  it('refuses a shipped file that does not match its name, and writes nothing', async () => {
    const other = identityLut(17)
    other.values[0] = 1
    await writeFile(path.join(assets, FILE), gzipSync(encodeLut(other)))

    await expect(store.pathOf(HASH)).rejects.toThrow(DataIntegrityError)
    expect(await readdir(path.join(root, 'data'))).toEqual([])
  })
})
