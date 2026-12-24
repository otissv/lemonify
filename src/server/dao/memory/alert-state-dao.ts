import type { AlertState, AlertStateDao } from '../alert-state-dao.ts'

/** Also what one web server keeps of the alerts about its own requests, which no other server can see. */
export class MemoryAlertStateDao implements AlertStateDao {
  readonly #alerts = new Map<string, AlertState>()

  async begin(alert: AlertState): Promise<boolean> {
    if (this.#alerts.has(alert.key)) return false
    this.#alerts.set(alert.key, alert)
    return true
  }

  async end(key: string): Promise<boolean> {
    return this.#alerts.delete(key)
  }

  async list(): Promise<AlertState[]> {
    return [...this.#alerts.values()].sort((a, b) => (a.key < b.key ? -1 : 1))
  }
}
