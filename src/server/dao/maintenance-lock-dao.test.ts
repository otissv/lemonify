// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createTestDatabase } from '../testing/test-database'
import type { TestDatabase } from '../testing/test-database'
import { PostgresMaintenanceLockDao } from './postgres/maintenance-lock-dao'

let test: TestDatabase

beforeEach(async () => {
  test = await createTestDatabase()
})

afterEach(() => test.close())

describe('PostgresMaintenanceLockDao', () => {
  it('lets one server clean up at a time, and the next once it is done', async () => {
    const [one, two] = [
      new PostgresMaintenanceLockDao(test.database),
      new PostgresMaintenanceLockDao(test.database),
    ]
    let second: boolean | undefined
    const first = await one.whileHeld(async () => {
      second = await two.whileHeld(async () => {
        throw new Error('It must not run.')
      })
    })
    expect([first, second]).toEqual([true, false])
    expect(await two.whileHeld(async () => {})).toBe(true)
  })

  it('lets go when the work fails', async () => {
    const lock = new PostgresMaintenanceLockDao(test.database)
    await expect(
      lock.whileHeld(async () => {
        throw new Error('disk full')
      }),
    ).rejects.toThrow('disk full')
    expect(await lock.whileHeld(async () => {})).toBe(true)
  })
})
