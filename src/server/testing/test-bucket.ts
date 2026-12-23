import { randomUUID } from 'node:crypto'

import { inject } from 'vitest'

import type { R2Config } from '../storage/r2-config.ts'
import { STAND_IN_KEYS } from './stand-in-s3.ts'

declare module 'vitest' {
  interface ProvidedContext {
    /** Where the test run's stand-in for R2 listens. */
    objectStorage: string
  }
}

export type TestBucket = {
  config: R2Config
  /** Drops the bucket and what it holds. */
  close(): Promise<void>
}

/** A bucket of its own on the run's stand-in for R2, which processes the test starts can reach too. */
export function createTestBucket(): TestBucket {
  const endpoint = inject('objectStorage')
  const bucket = `test-${randomUUID()}`
  return {
    config: { endpoint, bucket, ...STAND_IN_KEYS },
    async close() {
      await fetch(`${endpoint}/${bucket}`, {
        method: 'DELETE',
        headers: { Authorization: `Credential=${STAND_IN_KEYS.accessKeyId}/` },
      })
    },
  }
}
