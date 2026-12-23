/** Where the open tabs hear what changed. */
export class RealtimeService {
  readonly #url: string

  constructor(url: string) {
    this.#url = url
  }

  address(): { url: string } {
    return { url: this.#url }
  }
}
