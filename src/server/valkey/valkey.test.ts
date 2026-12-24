// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { afterEach, describe, expect, it } from 'vitest'

import { readEnvironment } from '../config/environment.ts'
import { MemoryLogger } from '../http/logger.ts'
import { loadValkeyConfig } from './valkey-config.ts'
import { Valkey } from './valkey.ts'

const CLOSED_PORT = 1
let valkey: Valkey | undefined

afterEach(async () => {
  await valkey?.close()
  valkey = undefined
})

describe('whether Valkey can be used', () => {
  it('is so when it answers', async () => {
    const config = loadValkeyConfig(readEnvironment())
    valkey = await Valkey.connect(
      { ...config, prefix: `test-${randomUUID()}` },
      new MemoryLogger(),
    )
    expect(await valkey.isReachable()).toBe(true)
  })

  it('is not so when nothing is there', async () => {
    valkey = await Valkey.connect(
      {
        host: '127.0.0.1',
        port: CLOSED_PORT,
        password: 'none',
        prefix: 'test',
        tls: false,
      },
      new MemoryLogger(),
    )
    expect(await valkey.isReachable()).toBe(false)
  })
})
