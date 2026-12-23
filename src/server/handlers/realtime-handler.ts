import type { RealtimeService } from '../services/realtime-service.ts'

export class RealtimeHandler {
  readonly #realtime: RealtimeService

  constructor(realtime: RealtimeService) {
    this.#realtime = realtime
  }

  address(): { url: string } {
    return this.#realtime.address()
  }
}
