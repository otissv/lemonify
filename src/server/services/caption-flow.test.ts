import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { CaptionAuthor, CaptionState } from '@/features/sources/caption'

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

/** Waits until every caption job of Ann's has ended. */
async function captionJobsEnded(): Promise<void> {
  const limit = Date.now() + WAIT_MS
  while (Date.now() < limit) {
    const found = (
      await t.app.jobs.list(t.ann, {
        kind: JobKind.CaptionPictures,
      })
    ).items
    if (found.length > 0 && found.every(({ state }) => isTerminal(state)))
      return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The pictures were not captioned in time.')
}

describe('captions, from upload to search (AI tools decisions 85 to 90)', () => {
  it('captions a new picture on a CPU worker, keeps it in Postgres, and a search finds the picture by its caption', async () => {
    const photo = await t.uploadImage(t.ann, '#336699', 'IMG_0001.jpg')
    expect((await t.app.captions.caption(t.ann, photo.id)).state).toBe(
      CaptionState.Waiting,
    )
    await t.app.scheduler.start()
    await captionJobsEnded()

    expect(await t.app.captions.caption(t.ann, photo.id)).toEqual({
      sourceId: photo.id,
      state: CaptionState.Written,
      text: `A picture of ${photo.contentHash}.`,
      writtenBy: CaptionAuthor.Model,
      revision: null,
    })
    expect(t.changes.eventsFor('ann')).toContainEqual({
      type: 'captions.changed',
    })

    await t.app.captions.write(t.ann, photo.id, {
      revision: null,
      text: 'A blue lake at dawn.',
    })
    const results = await t.app.search.search(t.ann, { q: 'lake dawn' })
    expect(results.items[0]).toMatchObject({
      image: { id: photo.id },
      by: MatchedBy.Caption,
    })
  })

  it("never shows a person another's caption, and forgets a picture's caption when it is deleted", async () => {
    const mine = await t.uploadImage(t.ann, '#336699', 'a.png')
    const theirs = await t.uploadImage(t.bob, '#993366', 'b.png')
    await t.app.captions.write(t.bob, theirs.id, {
      revision: null,
      text: 'Bob only.',
    })
    await expect(t.app.captions.caption(t.ann, theirs.id)).rejects.toThrow(
      'That image does not exist.',
    )
    await expect(
      t.app.captions.write(t.ann, theirs.id, {
        revision: null,
        text: 'Mine now.',
      }),
    ).rejects.toThrow('That image does not exist.')

    await t.app.captions.write(t.ann, mine.id, {
      revision: null,
      text: 'A square.',
    })
    await t.app.sources.delete(t.ann, { ids: [mine.id] })
    const row = await t.app
      .database('source_captions')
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
    const queued = (
      await t.app.jobs.list(t.ann, {
        kind: JobKind.CaptionPictures,
      })
    ).items
    expect(queued).toHaveLength(1)
  })
})
