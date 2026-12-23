import path from 'node:path'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { sourcesDir } from '../config/config.ts'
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

/** Waits until every search job of Ann's has ended. */
async function pictureJobsEnded(): Promise<void> {
  const limit = Date.now() + WAIT_MS
  while (Date.now() < limit) {
    const found = (
      await t.app.jobs.list(t.ann, { kind: JobKind.SearchPictures })
    ).items
    if (found.length > 0 && found.every(({ state }) => isTerminal(state)))
      return
    await new Promise((resolve) => setTimeout(resolve, 5))
  }
  throw new Error('The pictures were not worked out in time.')
}

describe('search by meaning, from upload to search (AI tools decisions 77 to 83)', () => {
  it('works a new picture out in a CPU worker, keeps its numbers in Postgres, and finds it by meaning and by name', async () => {
    const cat = await t.uploadImage(t.ann, '#336699', 'IMG_0001.jpg')
    const dog = await t.uploadImage(t.ann, '#993366', 'dog.png')
    expect(await t.app.search.waiting(t.ann)).toEqual({ waiting: 2 })
    await t.app.scheduler.start()
    await pictureJobsEnded()

    expect(t.searchEngine.pictures.sort()).toEqual(
      [cat, dog]
        .map(({ contentHash }) =>
          path.join(sourcesDir(t.app.config), contentHash),
        )
        .sort(),
    )
    expect(await t.app.search.waiting(t.ann)).toEqual({ waiting: 0 })
    expect(t.changes.eventsFor('ann')).toContainEqual({
      type: 'search.changed',
    })

    const results = await t.app.search.search(t.ann, { q: 'dog' })
    expect(results.items.map(({ image, by }) => [image.id, by])).toEqual([
      [dog.id, MatchedBy.Name],
      [cat.id, MatchedBy.Meaning],
    ])
    expect(t.searchEngine.texts).toEqual(['dog'])

    const similar = await t.app.search.similar(t.ann, cat.id)
    expect(similar.items.map(({ image }) => image.id)).toEqual([dog.id])
    expect(similar.items[0]?.score).toBeCloseTo(1, 5)
  })

  it("never shows a person another's pictures, and forgets a picture's numbers when it is deleted", async () => {
    const mine = await t.uploadImage(t.ann, '#336699', 'a.png')
    const theirs = await t.uploadImage(t.bob, '#993366', 'b.png')
    await t.app.scheduler.start()
    await pictureJobsEnded()

    const results = await t.app.search.search(t.ann, { q: 'anything' })
    expect(results.items.map(({ image }) => image.id)).toEqual([mine.id])
    await expect(t.app.search.similar(t.ann, theirs.id)).rejects.toThrow(
      'That image does not exist.',
    )

    await t.app.sources.delete(t.ann, { ids: [mine.id] })
    const row = await t.app
      .database('source_embeddings')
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
        kind: JobKind.SearchPictures,
      })
    ).items
    expect(queued).toHaveLength(1)
  })
})
