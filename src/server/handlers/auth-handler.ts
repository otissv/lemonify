import type { AuthOptions } from '@/features/auth/auth-view'

import type { AuthService } from '../services/auth-service.ts'

export class AuthHandler {
  readonly #auth: AuthService

  constructor(auth: AuthService) {
    this.#auth = auth
  }

  options(): AuthOptions {
    return this.#auth.options()
  }
}
