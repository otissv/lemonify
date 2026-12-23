import type { AuthOptions } from '@/features/auth/auth-view'

/** What a person must know to sign in; signing in itself is Better Auth's. */
export class AuthService {
  readonly #emailEnabled: boolean

  constructor({ emailEnabled }: AuthOptions) {
    this.#emailEnabled = emailEnabled
  }

  options(): AuthOptions {
    return { emailEnabled: this.#emailEnabled }
  }
}
