/** A value loaded once on first use and shared by every caller; a load that fails is tried again next time. */
export class Lazy<T> {
  #loading: Promise<T> | undefined
  readonly #load: () => Promise<T>

  constructor(load: () => Promise<T>) {
    this.#load = load
  }

  get(): Promise<T> {
    this.#loading ??= this.#load().catch((error: unknown) => {
      this.#loading = undefined
      throw error
    })
    return this.#loading
  }

  /** What was loaded, if it loaded, and forgets it. */
  async take(): Promise<T | undefined> {
    const loading = this.#loading
    this.#loading = undefined
    return loading?.catch(() => undefined)
  }
}
