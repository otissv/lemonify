import type { DatabaseIdentity } from '../storage/bucket-owner.ts'

export interface DatabaseIdentityDao {
  read(): Promise<DatabaseIdentity>
}
