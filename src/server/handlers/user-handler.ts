import type { Me } from '@/features/auth/auth-view'

import type { UserService } from '../services/user-service.ts'
import type { HandlerContext } from './handler-context.ts'

export class UserHandler {
  readonly #users: UserService

  constructor(users: UserService) {
    this.#users = users
  }

  me({ actor }: HandlerContext): Promise<Me> {
    return this.#users.me(actor)
  }
}
