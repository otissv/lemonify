import type { PageRequest } from '../../lists/page.ts'
import type { ActivityDao, ActivityRecord } from '../activity-dao.ts'
import { pageItems } from './page-rows.ts'

export class MemoryActivityDao implements ActivityDao {
  #records: ActivityRecord[] = []

  async insert(record: ActivityRecord): Promise<void> {
    this.#records.push(record)
  }

  async listPage(
    ownerId: string,
    request: PageRequest,
  ): Promise<ActivityRecord[]> {
    return pageItems(
      this.#records.filter((record) => record.ownerId === ownerId),
      ({ id, at }) => ({ key: at, id }),
      request,
    )
  }

  async deleteBefore(cutoff: string): Promise<number> {
    const kept = this.#records.filter(({ at }) => at >= cutoff)
    const gone = this.#records.length - kept.length
    this.#records = kept
    return gone
  }
}
