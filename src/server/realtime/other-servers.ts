import { randomUUID } from 'node:crypto'

import { z } from 'zod'

import { RealtimeEventSchema } from '@/features/realtime/realtime-events'
import type { RealtimeEvent } from '@/features/realtime/realtime-events'

import type { Logger } from '../http/logger.ts'
import type { Valkey } from '../valkey/valkey.ts'
import type { ChangePublisher } from './change-publisher.ts'

const CHANNEL = 'changes'

const changeSchema = z.strictObject({
  /** The server that made it, whose own tabs have been told. */
  from: z.string().min(1),
  userId: z.string().min(1),
  event: RealtimeEventSchema,
})

export type OtherServersListener = {
  onChange(userId: string, event: RealtimeEvent): void
  /** Changes made on other servers may have been missed. */
  onMissed(): void
}

/** The other web servers on the same database: tells them what changed on this one, and hears what changed on them. */
export class OtherServers implements ChangePublisher {
  readonly #id = randomUUID()
  readonly #valkey: Pick<Valkey, 'publish' | 'listen'>
  readonly #logger: Logger

  constructor(valkey: Pick<Valkey, 'publish' | 'listen'>, logger: Logger) {
    this.#valkey = valkey
    this.#logger = logger
  }

  publish(userId: string, event: RealtimeEvent): void {
    this.#valkey.publish(
      CHANNEL,
      JSON.stringify({ from: this.#id, userId, event }),
    )
  }

  listen({ onChange, onMissed }: OtherServersListener): Promise<void> {
    return this.#valkey.listen(
      CHANNEL,
      (message) => {
        const change = this.#read(message)
        if (change === undefined || change.from === this.#id) return
        onChange(change.userId, change.event)
      },
      onMissed,
    )
  }

  #read(message: string): z.infer<typeof changeSchema> | undefined {
    try {
      return changeSchema.parse(JSON.parse(message))
    } catch (error) {
      this.#logger.warn('A change from another web server was not understood', {
        detail: error instanceof Error ? error.message : String(error),
      })
      return undefined
    }
  }
}
