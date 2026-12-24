import type {
  AgentPicturesService,
  SeenPicture,
} from '../services/agent-pictures-service.ts'
import type { HandlerContext } from './handler-context.ts'

/** Pictures for agents to look at. */
export class AgentPictureHandler {
  readonly #pictures: AgentPicturesService

  constructor(pictures: AgentPicturesService) {
    this.#pictures = pictures
  }

  look({ actor, query, signal }: HandlerContext): Promise<SeenPicture> {
    return this.#pictures.look(actor, query, signal)
  }
}
