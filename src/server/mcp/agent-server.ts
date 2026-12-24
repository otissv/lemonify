import { McpServer, requireScopes } from '@modelcontextprotocol/server'
import type {
  CallToolResult,
  InputRequiredResult,
  RequestStateCodec,
  ServerContext,
} from '@modelcontextprotocol/server'

import { AgentScope } from '@/features/agents/agent'
import { KeyAccess } from '@/features/api-keys/api-key'

import type { AgentHolder } from '../domain/agent.ts'
import type { AgentHandlers } from '../handlers/agent-handlers.ts'
import { charge } from '../http/guard.ts'
import type { Logger } from '../http/logger.ts'
import type { Charge, RateLimiter } from '../limits/rate-limiter.ts'
import { WORK_COSTS } from '../limits/rate-limits.ts'
import { ToolOutcome } from '../metrics/request-metrics.ts'
import type { RequestCounter } from '../metrics/request-metrics.ts'
import { agentFailure } from './agent-failure.ts'
import { isForReading } from './agent-tool.ts'
import type { AgentTool, ToolAnswer } from './agent-tool.ts'
import { bringsAnswer, confirmation } from './confirmation.ts'
import type { AskedQuestion } from './confirmation.ts'

const NAME = 'lemonify'
const TITLE = 'Lemonify'
const VERSION = '1.0.0'

const INSTRUCTIONS = `Lemonify edits images. A library holds the person's images. A document is one picture made of steps, from the bottom up: layers, edits and AI tools, none of which change the original image. A workflow does the same steps to many images.

To edit a photo: find_images, create_document with its imageId, describe_edits for the changes you need, edit, then look_at the document to check your work. export_document makes the file.
To edit many: create_workflow, edit it with set-inputs, then run_workflow.

Every edit can be undone with undo. The person sees your changes as you make them.`

const READ_ONLY =
  'You may only look. Ask your person to approve you again with full access.'

export type AgentServerDependencies = {
  tools: ReadonlyArray<AgentTool>
  handlers: AgentHandlers
  rateLimiter: RateLimiter
  logger: Logger
  metrics: RequestCounter
  siteUrl: string
  questions: RequestStateCodec<AskedQuestion>
}

/** What the deletion costs is taken once the person agreed. */
const ONLY_ASKING: ReadonlyArray<Charge> = [
  { kind: 'work', cost: WORK_COSTS.default },
]

type Answered = CallToolResult | InputRequiredResult

function answerOf({ data, picture }: ToolAnswer): CallToolResult {
  const content: CallToolResult['content'] = [
    { type: 'text', text: JSON.stringify(data) },
  ]
  if (picture !== undefined) {
    content.push({
      type: 'image',
      data: picture.data.toString('base64'),
      mimeType: picture.mediaType,
    })
  }
  return { content }
}

function refusal(message: string): CallToolResult {
  return { isError: true, content: [{ type: 'text', text: message }] }
}

/** The tools for one agent, for one request: it keeps nothing between requests, so any server can answer the next. */
export function agentServer(
  deps: AgentServerDependencies,
  holder: AgentHolder,
): McpServer {
  const { tools, handlers, siteUrl, questions } = deps
  const server = new McpServer(
    { name: NAME, title: TITLE, version: VERSION, websiteUrl: siteUrl },
    {
      instructions: INSTRUCTIONS,
      requestState: { verify: questions.verify },
      // A client of an older revision cannot be asked in the middle of a request that nothing is kept of.
      inputRequired: { legacyShim: false },
    },
  )

  async function use(
    tool: AgentTool,
    input: unknown,
    context: ServerContext,
  ): Promise<Answered> {
    if (!isForReading(tool) && holder.access !== KeyAccess.Full) {
      return refusal(READ_ONLY)
    }
    const { actor } = holder
    const { signal } = context.mcpReq
    const call = { actor, handlers, siteUrl, signal }
    const isOnlyAsking = tool.question !== undefined && !bringsAnswer(context)
    const charges = isOnlyAsking ? ONLY_ASKING : chargesOf(tool, input)
    await charge(deps, `agent:${holder.agentId}`, charges, new Headers())
    const outcome = await confirmation(
      questions,
      server.server.getClientCapabilities(),
      { tool, call, input },
      context,
    )
    if (outcome.kind === 'refused') return refusal(outcome.reason)
    if (outcome.kind === 'asking') return outcome.question
    return answerOf(await tool.run(call, input))
  }

  for (const tool of tools) {
    const isReading = isForReading(tool)
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.input,
        annotations: {
          title: tool.title,
          readOnlyHint: isReading,
          destructiveHint: tool.question !== undefined,
          idempotentHint: isReading || tool.isRepeatable === true,
          openWorldHint: false,
        },
        ...(isReading
          ? {}
          : {
              scopeChallenge: requireScopes(AgentScope.Read, AgentScope.Write),
            }),
      },
      (input, context) =>
        counted(deps, tool, holder, () => use(tool, input, context)),
    )
  }
  return server
}

/** What a use of a tool takes from its agent's limits. Being used is work itself, since an older app can send many uses in one request. */
function chargesOf({ work, costOf }: AgentTool, input: unknown): Charge[] {
  const own = costOf?.(input) ?? (work === undefined ? 0 : WORK_COSTS[work])
  const cost = WORK_COSTS.default + own
  const charges: Charge[] = [{ kind: 'work', cost }]
  if (work !== undefined) charges.push({ kind: work })
  return charges
}

/** Runs a tool with a line in the log and in the metrics, and answers a failure in words. */
async function counted(
  { logger, metrics }: Pick<AgentServerDependencies, 'logger' | 'metrics'>,
  { name: tool }: AgentTool,
  { agentId }: AgentHolder,
  run: () => Promise<Answered>,
): Promise<Answered> {
  const started = Date.now()
  const used = (outcome: ToolOutcome): number => {
    const ms = Date.now() - started
    metrics.usedTool({ tool, outcome, ms })
    return ms
  }
  try {
    const answer = await run()
    const isRefused = 'isError' in answer && answer.isError === true
    const ms = used(isRefused ? ToolOutcome.Refused : ToolOutcome.Ok)
    logger.info('mcp', { tool, agentId, ms })
    return answer
  } catch (error) {
    const { message, isOurs } = agentFailure(error, logger, { tool, agentId })
    used(isOurs ? ToolOutcome.Failed : ToolOutcome.Refused)
    return refusal(message)
  }
}
