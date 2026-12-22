// @vitest-environment node
import { randomUUID } from 'node:crypto'

import { afterEach, describe, expect, it } from 'vitest'

import { readEnvironment } from '../config/environment.ts'
import { UnavailableError } from '../errors.ts'
import { MemoryLogger } from '../http/logger.ts'
import { loadValkeyConfig } from '../valkey/valkey-config.ts'
import { Valkey } from '../valkey/valkey.ts'
import { MemoryRateLimiter } from './memory-rate-limiter.ts'
import { CONTRACT_RULES, describeRateLimiter } from './rate-limiter.contract.ts'
import { RATE_LIMITS, WORK_COSTS, rateLimitRules } from './rate-limits.ts'
import { ValkeyRateLimiter } from './valkey-rate-limiter.ts'

const connections: Valkey[] = []

afterEach(async () => {
  for (const connection of connections.splice(0)) await connection.close()
})

describeRateLimiter('MemoryRateLimiter', async () => {
  let now = 1_000_000
  const counts = new Map<string, number>()
  const make = () => new MemoryRateLimiter(() => now, CONTRACT_RULES, counts)
  return {
    limiter: make(),
    another: make(),
    wait: async (ms) => {
      now += ms
    },
  }
})

describeRateLimiter('ValkeyRateLimiter', async () => {
  const config = {
    ...loadValkeyConfig(readEnvironment()),
    prefix: `test-${randomUUID()}`,
  }
  const make = async () => {
    const valkey = await Valkey.connect(config, new MemoryLogger())
    connections.push(valkey)
    return new ValkeyRateLimiter(valkey, {
      ...rateLimitRules(),
      ...CONTRACT_RULES,
    })
  }
  return {
    limiter: await make(),
    another: await make(),
    wait: (ms) => new Promise((resolve) => setTimeout(resolve, ms)),
  }
})

describe('ValkeyRateLimiter with no Valkey to reach', () => {
  it('says so at once instead of making the request wait', async () => {
    const logger = new MemoryLogger()
    const valkey = await Valkey.connect(
      {
        host: '127.0.0.1',
        port: 1,
        password: 'none',
        tls: false,
        prefix: 'test',
      },
      logger,
    )
    connections.push(valkey)
    const limiter = new ValkeyRateLimiter(valkey, rateLimitRules())
    const started = Date.now()
    await expect(limiter.take('ann', [{ kind: 'default' }])).rejects.toThrow(
      UnavailableError,
    )
    expect(Date.now() - started).toBeLessThan(100)
    expect(logger.lines.filter(({ level }) => level === 'error')).toHaveLength(
      1,
    )
  })
})

describe('the limits', () => {
  it('are as many times looser as the multiplier says', () => {
    const rules = rateLimitRules(4)
    expect(rules.default).toEqual({
      burst: RATE_LIMITS.default.burst * 4,
      refillMs: RATE_LIMITS.default.refillMs / 4,
    })
  })

  it('count an AI job as more work than a render, and a render as more than a rename', () => {
    expect(WORK_COSTS.ai).toBeGreaterThan(WORK_COSTS.queue)
    expect(WORK_COSTS.queue).toBeGreaterThan(WORK_COSTS.default)
    expect(WORK_COSTS.picture).toBe(0)
  })

  it('are strictest for uploads and loosest for pictures', () => {
    expect(RATE_LIMITS.upload.burst).toBeLessThan(RATE_LIMITS.default.burst)
    expect(RATE_LIMITS.picture.burst).toBeGreaterThan(RATE_LIMITS.default.burst)
  })
})
