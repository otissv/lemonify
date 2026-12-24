import type { z } from 'zod'

import { KeyAccess } from '@/features/api-keys/api-key'
import type { RequestKind } from '@/features/api/request-kind'

import type { Actor } from '../domain/actor.ts'
import type { AgentHandlers } from '../handlers/agent-handlers.ts'

/** One use of a tool: whom it is for, and what it can reach. */
export type AgentCall = {
  actor: Actor
  handlers: AgentHandlers
  /** The address of the website, for links a person can open. */
  siteUrl: string
  /** Ends when the agent no longer waits for the answer. */
  signal?: AbortSignal | undefined
}

/** What a tool answers: facts as JSON, and a picture when it was asked to show one. */
export type ToolAnswer = {
  data: unknown
  picture?: { data: Buffer; mediaType: string }
}

type ToolDescription = {
  name: string
  title: string
  /** Written for the agent: what it does, when to use it, and what to do next. */
  description: string
  /** What the agent must have been allowed: read, or full to change something. */
  access: KeyAccess
  /** The kind of work it causes, on top of the request itself; none when left out. */
  work?: RequestKind
  /** Whether doing it again changes nothing more. */
  isRepeatable?: boolean
}

type ToolWork<TInput> = {
  /** How much of the agent's work limit it takes, when the kind of work does not say. */
  costOf?(input: TInput): number
  run(call: AgentCall, input: TInput): Promise<ToolAnswer>
  /** What the person is asked before it runs. A tool with a question deletes something, and does nothing without a yes. */
  question?(call: AgentCall, input: TInput): Promise<string>
}

/** A tool whose input is checked where it is used, so tools of any input can be listed together. */
export type AgentTool = ToolDescription &
  ToolWork<unknown> & { input: z.ZodObject }

export function defineTool<TInput extends z.ZodObject>({
  input,
  run,
  costOf,
  question,
  ...description
}: ToolDescription &
  ToolWork<z.output<TInput>> & { input: TInput }): AgentTool {
  return {
    ...description,
    input,
    run: (call, given) => run(call, input.parse(given)),
    ...(costOf === undefined
      ? {}
      : { costOf: (given) => costOf(input.parse(given)) }),
    ...(question === undefined
      ? {}
      : { question: (call, given) => question(call, input.parse(given)) }),
  }
}

export function isForReading({ access }: Pick<AgentTool, 'access'>): boolean {
  return access === KeyAccess.Read
}
