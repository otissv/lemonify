// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { readEnvironment } from '../config/environment.ts'
import { MemoryLogger } from '../http/logger.ts'
import { loadValkeyConfig } from '../valkey/valkey-config.ts'
import { Valkey } from '../valkey/valkey.ts'
import { ValkeyConnectionCounts } from './connection-counts.ts'
import type { ConnectionCounts } from './connection-counts.ts'
import { MemoryConnectionCounts } from './memory-connection-counts.ts'

const LIMITS = { perUser: 2, lastsMs: 200 }

type Made = {
  /** The counts two web servers have. */
  servers: [ConnectionCounts, ConnectionCounts]
  wait(ms: number): Promise<void>
}

const connections: Valkey[] = []

afterEach(async () => {
  for (const connection of connections.splice(0)) await connection.close()
})

async function memory(): Promise<Made> {
  let now = 1000
  const open = new Map<string, Map<string, number>>()
  const make = () => new MemoryConnectionCounts(LIMITS, () => now, open)
  return {
    servers: [make(), make()],
    wait: async (ms) => {
      now += ms
    },
  }
}

async function valkey(): Promise<Made> {
  const config = {
    ...loadValkeyConfig(readEnvironment()),
    prefix: `test-${randomUUID()}`,
  }
  const make = async () => {
    const connection = await Valkey.connect(config, new MemoryLogger())
    connections.push(connection)
    return new ValkeyConnectionCounts(connection, LIMITS)
  }
  return {
    servers: [await make(), await make()],
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
}

describe.each([
  ['MemoryConnectionCounts', memory],
  ['ValkeyConnectionCounts', valkey],
])('%s', (_name, make) => {
  let first: ConnectionCounts
  let second: ConnectionCounts
  let wait: Made['wait']

  beforeEach(async () => {
    const made = await make()
    ;[first, second] = made.servers
    wait = made.wait
  })

  it('counts a person’s connections on every server together', async () => {
    expect(await first.take('ann', 'a')).toBe(true)
    expect(await second.take('ann', 'b')).toBe(true)
    expect(await first.take('ann', 'c')).toBe(false)
    expect(await second.take('ann', 'c')).toBe(false)
    expect(await first.take('bob', 'd')).toBe(true)
  })

  it('makes room when one closes', async () => {
    await first.take('ann', 'a')
    await first.take('ann', 'b')
    await first.release('ann', 'a')
    expect(await second.take('ann', 'c')).toBe(true)
  })

  it('stops counting those of a server that died, and keeps those still open', async () => {
    await first.take('ann', 'died')
    await second.take('ann', 'open')
    await wait(120)
    await second.keep('ann', ['open'])
    await wait(120)
    expect(await second.take('ann', 'new')).toBe(true)
    expect(await second.take('ann', 'one more')).toBe(false)
  })
})
