// @vitest-environment node
import { mkdtemp, readFile, rm } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createPortraitFocusStep } from '@/features/portrait-focus/portrait-focus'
import { pipelineOf } from '@/test/pipelines'

import { documentRecord } from '../dao/contract/library-dao.contract.ts'
import { MemoryDocumentDao } from '../dao/memory/document-dao.ts'
import { MemoryStore } from '../dao/memory/store.ts'
import { storedDepth } from '../portrait/depth-records.ts'
import { FileRenderStore } from '../tools/render-store.ts'
import { ownedDepthFile } from './used-pictures.ts'

const DEPTH = storedDepth(new Uint8Array([137, 80, 78, 71, 1, 2, 3]))

let root: string
let documents: MemoryDocumentDao
let renders: FileRenderStore

beforeEach(async () => {
  root = await mkdtemp(path.join(os.tmpdir(), 'depth-file-'))
  documents = new MemoryDocumentDao(new MemoryStore())
  renders = new FileRenderStore(root, 1_000_000)
  const step = {
    ...createPortraitFocusStep(),
    depth: { digest: DEPTH.digest, from: 'a'.repeat(64) },
  }
  await documents.insert(
    documentRecord({ pipeline: pipelineOf(step) }),
    [],
    undefined,
    {
      depths: [DEPTH],
      byteLimit: Number.MAX_SAFE_INTEGER,
    },
  )
})

afterEach(async () => {
  await rm(root, { recursive: true, force: true })
})

describe("a Portrait focus depth as the server's engine reads it (AI tools decision 40)", () => {
  it("writes the owner's depth to a file once and gives its path", async () => {
    const depthFile = ownedDepthFile('ann', { documents, renders })
    const file = await depthFile(DEPTH.digest)
    if (file === undefined) throw new Error('no file')
    expect(new Uint8Array(await readFile(file))).toEqual(DEPTH.png)
    expect(await depthFile(DEPTH.digest)).toBe(file)
  })

  it("never gives another owner's depth, even once it is written", async () => {
    await ownedDepthFile('ann', { documents, renders })(DEPTH.digest)
    expect(
      await ownedDepthFile('bea', { documents, renders })(DEPTH.digest),
    ).toBeUndefined()
    expect(
      await ownedDepthFile('ann', { documents, renders })('e'.repeat(64)),
    ).toBeUndefined()
  })
})
