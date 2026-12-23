import { rm, stat } from 'node:fs/promises'
import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { AiToolId } from '@/features/ai/ai-tools'
import { createAiStep } from '@/features/pipeline/pipeline'

import { renderCacheDir, sourcesDir } from '../config/config.ts'
import { ResultKind } from '../dao/result-dao.ts'
import { JobKind, JobState, isTerminal } from '../jobs/job-types.ts'
import { R2ObjectStorage } from '../storage/r2-object-storage.ts'
import { RenderKind } from '../tools/render-store.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'

const SETTINGS = { model: 'm', scale: 4, iterations: 1, tta: false } as const
const WAIT_MS = 3000
const FIRST = { level: 0, column: 0, row: 0 }

let t: TestApp

beforeEach(async () => {
  t = await createTestApp()
})

afterEach(async () => {
  await t.close()
})

function copyFile(key: string): string {
  return path.join(
    renderCacheDir(t.app.config),
    RenderKind.PreviewCopy,
    `${key}.pyramid`,
  )
}

async function exists(file: string): Promise<boolean> {
  try {
    await stat(file)
    return true
  } catch {
    return false
  }
}

/** Waits until every preview copy job of Ann's has ended, and gives them. */
async function copiesMade() {
  const limit = Date.now() + WAIT_MS
  while (Date.now() < limit) {
    const copies = (await t.app.jobs.list(t.ann, { kind: JobKind.PreviewCopy }))
      .items
    if (copies.length > 0 && copies.every(({ state }) => isTerminal(state))) {
      return copies
    }
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The preview copies were not made in time.')
}

describe('preview copies (decision 4)', () => {
  it('are made for an uploaded image in a CPU worker, once, named by its content', async () => {
    const source = await t.uploadImage(t.ann)
    await t.uploadImage(t.ann)
    await t.app.scheduler.start()

    const jobs = await copiesMade()

    expect(jobs.every(({ state }) => state === JobState.Done)).toBe(true)
    expect(t.imageEngine.copies).toEqual([
      {
        input: path.join(sourcesDir(t.app.config), source.contentHash),
        output: expect.any(String),
      },
    ])
    expect(await exists(copyFile(source.contentHash))).toBe(true)
    expect(await t.app.previewCopies.sourceInfo(t.ann, source.id)).toEqual({
      width: 40,
      height: 30,
      tileSize: 512,
    })
    const tile = await t.app.previewCopies.sourceTile(t.ann, source.id, FIRST)
    expect(tile.mediaType).toBe('image/webp')
  })

  it('are made for an AI result, named by its key', async () => {
    const source = await t.uploadImage(t.ann)
    const document = await t.app.documents.create(t.ann, source.id)
    const ai = createAiStep({ tool: AiToolId.Upscale, settings: SETTINGS })
    await t.app.documents.change(t.ann, document.id, document.revision, {
      type: 'add-step',
      step: ai,
      index: 0,
    })
    await t.app.renders.requestAiStep(t.ann, document.id, ai.id)
    await t.app.scheduler.start()

    const limit = Date.now() + WAIT_MS
    let keys: string[] = []
    while (keys.length === 0 && Date.now() < limit) {
      const results = await t.app.results.list(t.ann, {
        kind: ResultKind.AiStep,
      })
      keys = results.map(({ key }) => key)
      await new Promise((resolve) => setTimeout(resolve, 5))
    }
    const [key] = keys
    if (key === undefined) throw new Error('The AI step made no result.')
    const tile = await t.app.previewCopies.resultTile(t.ann, key, FIRST)

    expect(tile.mediaType).toBe('image/webp')
    expect(await exists(copyFile(key))).toBe(true)
  })

  it('are fetched from the bucket after this server let one go', async () => {
    const source = await t.uploadImage(t.ann)
    await t.app.scheduler.start()
    await copiesMade()
    await rm(copyFile(source.contentHash))

    const tile = await t.app.previewCopies.sourceTile(t.ann, source.id, FIRST)

    expect(tile.mediaType).toBe('image/webp')
    expect(t.imageEngine.copies).toHaveLength(1)
  })

  it('are made again when asked for after the bucket let one go too', async () => {
    const source = await t.uploadImage(t.ann)
    await t.app.scheduler.start()
    await copiesMade()
    await rm(copyFile(source.contentHash))
    const bucket = new R2ObjectStorage(t.app.config.r2)
    await bucket.remove(
      `renders/${RenderKind.PreviewCopy}/${source.contentHash}`,
    )
    bucket.close()

    const tile = await t.app.previewCopies.sourceTile(t.ann, source.id, FIRST)

    expect(tile.mediaType).toBe('image/webp')
    expect(t.imageEngine.copies).toHaveLength(2)
  })
})
