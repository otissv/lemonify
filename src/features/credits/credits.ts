import { STANDARD_LUT_CREDIT } from '../../features/luts/standard-lut.ts'
import { creditedModels } from '../../lib/images/model-credit.ts'
import type { CreditedModel } from '../../lib/images/model-credit.ts'

/** Everything whose licence requires credit: the standard LUTs, then the models. */
export function credits(): CreditedModel[] {
  return [{ ...STANDARD_LUT_CREDIT }, ...creditedModels()]
}
