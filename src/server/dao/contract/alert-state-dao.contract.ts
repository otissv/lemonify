import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import type { AlertState, AlertStateDao } from '../alert-state-dao.ts'

export type AlertStateDaoFixture = {
  dao: AlertStateDao
  close(): Promise<void>
}

const WAITING: AlertState = {
  key: 'waiting cpu preview',
  text: '3 preview jobs wait.',
  startedAt: '2026-01-01T00:00:00.000Z',
}

/** Every AlertStateDao implementation must pass these. */
export function alertStateDaoContract(
  implementation: string,
  create: () => Promise<AlertStateDaoFixture>,
): void {
  describe(`AlertStateDao contract: ${implementation}`, () => {
    let fixture: AlertStateDaoFixture

    beforeEach(async () => {
      fixture = await create()
    })

    afterEach(() => fixture.close())

    it('lets one of several that find an alert at once begin it', async () => {
      const { dao } = fixture
      const begun = await Promise.all(
        [1, 2, 3].map(() => dao.begin({ ...WAITING })),
      )
      expect(begun.filter(Boolean)).toHaveLength(1)
      expect(await dao.list()).toEqual([WAITING])
    })

    it('lets one of several end it, after which it can begin again', async () => {
      const { dao } = fixture
      await dao.begin(WAITING)
      const ended = await Promise.all([1, 2].map(() => dao.end(WAITING.key)))
      expect(ended.filter(Boolean)).toHaveLength(1)
      expect(await dao.list()).toEqual([])
      expect(await dao.begin(WAITING)).toBe(true)
    })

    it('lists them by their keys', async () => {
      const { dao } = fixture
      await dao.begin(WAITING)
      await dao.begin({ ...WAITING, key: 'failed export' })
      expect((await dao.list()).map(({ key }) => key)).toEqual([
        'failed export',
        'waiting cpu preview',
      ])
    })
  })
}
