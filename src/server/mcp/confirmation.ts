import { createHash } from 'node:crypto'

import { acceptedContent, inputRequired } from '@modelcontextprotocol/server'
import type {
  ClientCapabilities,
  InputRequiredResult,
  RequestStateCodec,
  ServerContext,
} from '@modelcontextprotocol/server'
import { z } from 'zod'

import type { AgentCall, AgentTool } from './agent-tool.ts'

const CANNOT_ASK =
  'Nothing was deleted: the person has to be asked first, and your app cannot ask them. They can delete it on the website.'
const SAID_NO = 'The person did not agree, so nothing was deleted.'
const OTHER_QUESTION =
  'That answer was to another question, so nothing was deleted. Call the tool again without it.'

const CONFIRM = 'confirm'
const confirmationSchema = z.object({
  delete: z.boolean().meta({
    title: 'Delete',
    description: 'This cannot be undone.',
  }),
})

/** What a question was about, signed and sent with it, so that only an answer to that very question counts. */
export type AskedQuestion = { asked: string }

/** What came of asking: the person agreed, was only now asked, or nothing may be done. */
export type Confirmation =
  | { kind: 'agreed' }
  | { kind: 'asking'; question: InputRequiredResult }
  | { kind: 'refused'; reason: string }

/** Says which tool was called with what, so an answer cannot be used for another call. */
function digestOf({ name }: AgentTool, input: unknown): string {
  return createHash('sha256')
    .update(JSON.stringify([name, input]))
    .digest('base64url')
}

function canAsk(client: ClientCapabilities | undefined): boolean {
  const asking = client?.elicitation
  if (asking === undefined) return false
  return asking.form !== undefined || asking.url === undefined
}

/** Whether this call brings the person's answer to a question. */
export function bringsAnswer({ mcpReq }: ServerContext): boolean {
  return mcpReq.requestState<AskedQuestion>() !== undefined
}

/** Asks the person before a tool that deletes runs, and reads their answer when the call comes back with it. */
export async function confirmation(
  questions: RequestStateCodec<AskedQuestion>,
  client: ClientCapabilities | undefined,
  { tool, call, input }: { tool: AgentTool; call: AgentCall; input: unknown },
  context: ServerContext,
): Promise<Confirmation> {
  if (tool.question === undefined) return { kind: 'agreed' }
  if (!canAsk(client)) return { kind: 'refused', reason: CANNOT_ASK }
  const asked = digestOf(tool, input)
  const { inputResponses, requestState } = context.mcpReq
  const state = requestState<AskedQuestion>()
  if (state === undefined) {
    const message = await tool.question(call, input)
    const question = inputRequired({
      inputRequests: {
        [CONFIRM]: inputRequired.elicit({
          message,
          requestedSchema: confirmationSchema,
        }),
      },
      requestState: await questions.mint({ asked }, context),
    })
    return { kind: 'asking', question }
  }
  if (state.asked !== asked) return { kind: 'refused', reason: OTHER_QUESTION }
  const answer = acceptedContent(inputResponses, CONFIRM, confirmationSchema)
  return answer?.delete === true
    ? { kind: 'agreed' }
    : { kind: 'refused', reason: SAID_NO }
}
