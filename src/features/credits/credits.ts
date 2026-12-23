import { creditedModels } from '../../lib/images/model-credit.ts'
import type { CreditedModel } from '../../lib/images/credited-model.ts'
import { STANDARD_CATALOGUE } from '../../server/tools/standard-catalogue.ts'

/** Everything whose licence requires credit: the sources of the standard LUTs, then the models. */
export function credits(): CreditedModel[] {
  const sources = Object.values(STANDARD_CATALOGUE.sources)
  return [...sources.map((source) => ({ ...source })), ...creditedModels()]
}
