import { credits } from '../../features/credits/credits.ts'
import type { CreditedModel } from '../../lib/images/credited-model.ts'

/** What the licences of the standard LUTs and the models require credit for (AI tools decision 8). */
export class CreditService {
  list(): CreditedModel[] {
    return credits()
  }
}
