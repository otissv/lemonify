// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { RealtimeEvent } from '@/features/realtime/realtime-events'

import { readEnvironment } from '../config/environment.ts'
import { MemoryLogger } from '../http/logger.ts'
import { loadValkeyConfig } from '../valkey/valkey-config.ts'
import type { ValkeyConfig } from '../valkey/valkey-config.ts'
import { Valkey } from '../valkey/valkey.ts'
import { OtherServers } from './other-servers.ts'

const EVENT: RealtimeEvent = { type: 'documents.changed' }

type Server = {
  servers: OtherServers
  valkey: Valkey
  logger: MemoryLogger
  heard: Array<{ userId: string; event: RealtimeEvent }>
  missed: ReturnType<typeof vi.fn>
}

const open: Valkey[] = []
let config: ValkeyConfig

beforeEach(() => {
  config = {
    ...loadValkeyConfig(readEnvironment()),
    prefix: `test-${randomUUID()}`,
  }
})

afterEach(async () => {
  for (const valkey of open.splice(0)) await valkey.close()
})

async function start(): Promise<Server> {
  const logger = new MemoryLogger()
  const valkey = await Valkey.connect(config, logger)
  open.push(valkey)
  const servers = new OtherServers(valkey, logger)
  const heard: Server['heard'] = []
  const missed = vi.fn()
  await servers.listen({
    onChange: (userId, event) => heard.push({ userId, event }),
    onMissed: missed,
  })
  await vi.waitFor(() => expect(missed).toHaveBeenCalledTimes(1))
  return { servers, valkey, logger, heard, missed }
}

describe('OtherServers', () => {
  it('tells every other web server what changed, and not the one that said it', async () => {
    const [one, two, three] = [await start(), await start(), await start()]
    one.servers.publish('ann', EVENT)
    const change = { userId: 'ann', event: EVENT }
    await vi.waitFor(() => {
      expect(two.heard).toEqual([change])
      expect(three.heard).toEqual([change])
    })
    expect(one.heard).toEqual([])
  })

  it('drops a message it does not understand, and hears the next', async () => {
    const [one, two] = [await start(), await start()]
    one.valkey.publish('changes', '{"from":"x"}')
    one.servers.publish('ann', EVENT)
    await vi.waitFor(() => expect(two.heard).toHaveLength(1))
    expect(two.logger.lines.map(({ level }) => level)).toEqual(['warn'])
  })

  it('never fails or waits when Valkey is away', async () => {
    config = { ...config, port: 1 }
    const logger = new MemoryLogger()
    const valkey = await Valkey.connect(config, logger)
    open.push(valkey)
    const servers = new OtherServers(valkey, logger)
    await servers.listen({ onChange: vi.fn(), onMissed: vi.fn() })
    expect(() => servers.publish('ann', EVENT)).not.toThrow()
  })
})
