import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { PictureTextState } from '@/features/sources/picture-text'

import { JobKind, isTerminal } from '../jobs/job-types.ts'
import { createTestApp } from '../testing/test-app.ts'
import type { TestApp } from '../testing/test-app.ts'
import { MatchedBy } from './search-service.ts'

const WAIT_MS = 5000

let t: TestApp

beforeEach(async () => {
  t = await createTestApp()
})

afterEach(async () => {
  await t.close()
})

/** Waits until every text reading job of Ann's has ended. */
async function readingEnded(): Promise<void> {
  const limit = Date.now() + WAIT_MS
  while (Date.now() < limit) {
    const found = (await t.app.jobs.list(t.ann, { kind: JobKind.ReadText }))
      .items
    if (found.length > 0 && found.every(({ state }) => isTerminal(state)))
      return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The text was not read in time.')
}

describe('text reading, from upload to search (AI tools decisions 92 to 98)', () => {
  it('reads a new picture on a CPU worker, keeps the text in Postgres, and a search finds the picture by it', async () => {
    const photo = await t.uploadImage(t.ann, '#336699', 'IMG_0001.jpg')
    expect((await t.app.texts.text(t.ann, photo.id)).state).toBe(
      PictureTextState.Waiting,
    )
    await t.app.scheduler.start()
    await readingEnded()

    expect(await t.app.texts.text(t.ann, photo.id)).toEqual({
      sourceId: photo.id,
      state: PictureTextState.Read,
      text: `Text of ${photo.contentHash} in latin`,
    })
    expect(t.changes.eventsFor('ann')).toContainEqual({ type: 'texts.changed' })
    const results = await t.app.search.search(t.ann, { q: 'latin' })
    expect(results.items[0]).toMatchObject({
      image: { id: photo.id },
      by: MatchedBy.Text,
    })
  })

  it('reads the library again when the person chooses another script, keeping the old text meanwhile', async () => {
    const photo = await t.uploadImage(t.ann, '#336699', 'a.png')
    await t.app.database('source_texts').insert({
      source_id: photo.id,
      script: 'latin',
      text: `Text of ${photo.contentHash} in latin`,
      read_at: new Date().toISOString(),
    })

    await t.app.texts.setScript(t.ann, {
      revision: null,
      script: 'english',
    })
    expect(await t.app.texts.text(t.ann, photo.id)).toMatchObject({
      state: PictureTextState.Waiting,
      text: `Text of ${photo.contentHash} in latin`,
    })
    expect(
      (await t.app.search.search(t.ann, { q: 'latin' })).items[0],
    ).toMatchObject({ by: MatchedBy.Text })

    await t.app.scheduler.start()
    await readingEnded()
    expect(await t.app.texts.text(t.ann, photo.id)).toMatchObject({
      state: PictureTextState.Read,
      text: `Text of ${photo.contentHash} in english`,
    })
    expect((await t.app.texts.script(t.bob)).script).toBe('latin')
  })

  it("never shows a person another's text, and forgets a picture's text when it is deleted", async () => {
    const mine = await t.uploadImage(t.ann, '#336699', 'a.png')
    const theirs = await t.uploadImage(t.bob, '#993366', 'b.png')
    await expect(t.app.texts.text(t.ann, theirs.id)).rejects.toThrow(
      'That image does not exist.',
    )
    await t.app.scheduler.start()
    await readingEnded()
    await t.app.sources.delete(t.ann, { ids: [mine.id] })
    const row = await t.app
      .database('source_texts')
      .where({ source_id: mine.id })
      .first()
    expect(row).toBeUndefined()
  })

  it('queues the pictures already in the library at startup, once per person', async () => {
    await t.app.database('sources').insert({
      id: 'old-1',
      owner_id: 'ann',
      content_hash: 'f'.repeat(64),
      file_name: 'old.png',
      media_type: 'image/png',
      bytes: 5,
      width: 8,
      height: 6,
      created_at: new Date().toISOString(),
    })
    await t.app.runMaintenance()
    await t.app.runMaintenance()
    expect(
      (await t.app.jobs.list(t.ann, { kind: JobKind.ReadText })).items,
    ).toHaveLength(1)
  })
})
