/** Lets one of the web servers on a database clean up at a time. */
export interface MaintenanceLockDao {
  /** Does the work unless another server is doing it. Returns whether it was done here. */
  whileHeld(work: () => Promise<void>): Promise<boolean>
}
