import type { CreditedModel } from '@/lib/images/credited-model'

import type { CreditService } from '../services/credit-service.ts'

export class CreditHandler {
  readonly #credits: CreditService

  constructor(credits: CreditService) {
    this.#credits = credits
  }

  list(): CreditedModel[] {
    return this.#credits.list()
  }
}
