import type {
  AgentJob,
  AgentRun,
  AgentWorkService,
} from '../services/agent-work-service.ts'
import type { HandlerContext, ItemContext } from './handler-context.ts'

/** Work that takes a while, for agents: exports, AI and runs. */
export class AgentWorkHandler {
  readonly #work: AgentWorkService

  constructor(work: AgentWorkService) {
    this.#work = work
  }

  export({ actor, body, signal }: HandlerContext): Promise<AgentJob> {
    return this.#work.export(actor, body, signal)
  }

  runAiStep({ actor, body, signal }: HandlerContext): Promise<AgentJob> {
    return this.#work.runAiStep(actor, body, signal)
  }

  addAiMask({ actor, body, signal }: HandlerContext): Promise<AgentJob> {
    return this.#work.addAiMask(actor, body, signal)
  }

  checkJob({ actor, params, signal }: ItemContext): Promise<AgentJob> {
    return this.#work.checkJob(actor, params.id, signal)
  }

  cancelJob({ actor, params }: ItemContext): Promise<AgentJob> {
    return this.#work.cancelJob(actor, params.id)
  }

  startRun({ actor, body, signal }: HandlerContext): Promise<AgentRun> {
    return this.#work.startRun(actor, body, signal)
  }

  checkRun({ actor, params, signal }: ItemContext): Promise<AgentRun> {
    return this.#work.checkRun(actor, params.id, signal)
  }

  cancelRun({ actor, params }: ItemContext): Promise<AgentRun> {
    return this.#work.cancelRun(actor, params.id)
  }
}
