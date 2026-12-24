export type AlertState = {
  key: string
  text: string
  startedAt: string
}

/** The alerts that have started and not ended, so each is told once, whoever finds it. */
export interface AlertStateDao {
  /** Returns whether it was not there yet. */
  begin(alert: AlertState): Promise<boolean>
  /** Returns whether it was still there. */
  end(key: string): Promise<boolean>
  list(): Promise<AlertState[]>
}
