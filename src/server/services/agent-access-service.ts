import { ActivityAction } from '@/features/activity/activity'
import {
  AgentScope,
  STAY_SIGNED_IN_SCOPE,
  accessOfScopes,
  approvedAgentSchema,
} from '@/features/agents/agent'
import type { AgentView } from '@/features/agents/agent'
import { KeyAccess } from '@/features/api-keys/api-key'

import type { AgentAccessDao, AgentRecord } from '../dao/agent-access-dao.ts'
import type { UserDao } from '../dao/user-dao.ts'
import type { ActivityRecorder } from '../domain/activity-recorder.ts'
import type { Actor } from '../domain/actor.ts'
import type {
  AgentDirectory,
  AgentHolder,
  AgentReader,
  AgentToken,
} from '../domain/agent.ts'
import { isoNow } from '../domain/clock.ts'
import type { Clock, IdGenerator } from '../domain/clock.ts'
import { NotFoundError } from '../errors.ts'
import type { Logger } from '../http/logger.ts'
import type { ChangePublisher } from '../realtime/change-publisher.ts'
import { checkedInput } from './checked-input.ts'

/** When an agent was last used is written down no more often than this, so using it does not write to the database each time. */
const USE_NOTED_EVERY_MS = 60_000
/** How long an agent that asked to sign in is remembered when nobody approved it. */
const UNAPPROVED_KEPT_MS = 86_400_000

const NOT_VALID = 'That agent is not valid.'
const MISSING = 'That agent does not exist.'
const NOBODY_THERE =
  'No agent is known by that address. Use the address the agent’s own instructions give.'

/** What a person agrees to when they approve an agent for each kind of access. */
const SCOPES: Record<KeyAccess, string[]> = {
  [KeyAccess.Read]: [AgentScope.Read, STAY_SIGNED_IN_SCOPE],
  [KeyAccess.Full]: [AgentScope.Read, AgentScope.Write, STAY_SIGNED_IN_SCOPE],
}

type AgentAccessServiceDependencies = {
  agents: AgentAccessDao
  users: Pick<UserDao, 'findById'>
  directory: AgentDirectory
  /** The address of the MCP endpoint, which an approval is for. */
  resource: string
  clock: Clock
  ids: IdGenerator
  /** Tells the person's open tabs that their agents changed. */
  changes: ChangePublisher
  activity: ActivityRecorder
  logger: Logger
}

/** What is remembered of an agent when it is gone. */
function factsOf({
  id,
  name,
  scopes,
}: AgentRecord): Pick<AgentView, 'id' | 'name' | 'access'> {
  return { id, name, access: accessOfScopes(scopes) }
}

function viewOf(record: AgentRecord): AgentView {
  const { id, name, address, scopes, approvedAt, lastUsedAt } = record
  const access = accessOfScopes(scopes)
  return { id, name, address, access, approvedAt, lastUsedAt }
}

/**
 * The agents a person lets act for them over MCP (decision 23 of the API
 * design). A token an agent was given cannot be taken back before it ends, so
 * every request also asks here whether its person still approves it.
 */
export class AgentAccessService implements AgentReader {
  readonly #deps: AgentAccessServiceDependencies

  constructor(deps: AgentAccessServiceDependencies) {
    this.#deps = deps
  }

  /** The person's agents, newest first. */
  async list({ userId }: Actor): Promise<AgentView[]> {
    return (await this.#deps.agents.listByOwner(userId)).map(viewOf)
  }

  /**
   * Approves an agent before it asks, so that it need not ask on the website.
   * One that is approved already gets the access given here instead.
   */
  async approve({ userId }: Actor, input: unknown): Promise<AgentView> {
    const asked = checkedInput(approvedAgentSchema, input, NOT_VALID)
    const { address, access } = asked
    const { agents, directory, resource, clock, ids, changes } = this.#deps
    if ((await directory.findAgent(address)) === null) {
      throw new NotFoundError(NOBODY_THERE, { field: 'address' })
    }
    const record = await agents.approve({
      id: ids.next(),
      ownerId: userId,
      address,
      scopes: SCOPES[access],
      resource,
      now: isoNow(clock),
    })
    changes.publish(userId, { type: 'agents.changed' })
    await this.#recordApproval(record)
    return viewOf(record)
  }

  /** Called when the person approved an agent on the website, which the sign-in system has kept already. */
  async approvedOnWebsite(userId: string, address: string): Promise<void> {
    const { agents, changes, logger } = this.#deps
    changes.publish(userId, { type: 'agents.changed' })
    try {
      const record = await agents.find(userId, address)
      if (record !== null) await this.#recordApproval(record)
    } catch (error) {
      logger.error('Who was approved as an agent could not be read', {
        userId,
        address,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }

  #recordApproval(record: AgentRecord): Promise<void> {
    return this.#deps.activity.record(record.ownerId, {
      action: ActivityAction.AgentApproved,
      ...factsOf(record),
    })
  }

  /** The agent is refused from its next request on, whatever tokens it holds. */
  async remove({ userId }: Actor, id: string): Promise<void> {
    const { agents, changes, activity } = this.#deps
    const removed = await agents.remove(userId, id)
    if (removed === null) throw new NotFoundError(MISSING)
    changes.publish(userId, { type: 'agents.changed' })
    await activity.record(userId, {
      action: ActivityAction.AgentRemoved,
      ...factsOf(removed),
    })
  }

  async holderOf(token: AgentToken): Promise<AgentHolder | null> {
    const { agents, users } = this.#deps
    const agent = await agents.find(token.userId, token.address)
    if (agent === null || isOlderThan(token, agent)) return null
    const scopes = token.scopes.filter((scope) => agent.scopes.includes(scope))
    if (!scopes.some(isForTools)) return null
    const owner = await users.findById(token.userId)
    if (owner === null) return null
    await this.#noteUse(agent)
    return {
      actor: { userId: owner.id, name: owner.name },
      agentId: agent.id,
      name: agent.name,
      access: accessOfScopes(scopes),
    }
  }

  /** Forgets tokens that ended, and agents that asked and were never approved. */
  async sweep(): Promise<number> {
    const { agents, clock } = this.#deps
    const now = clock.now()
    const unusedSince = new Date(now.getTime() - UNAPPROVED_KEPT_MS)
    return agents.sweep(now.toISOString(), unusedSince.toISOString())
  }

  /** A request is not refused because this could not be written. */
  async #noteUse({ id, lastUsedAt }: AgentRecord): Promise<void> {
    const { agents, clock, logger } = this.#deps
    const now = clock.now()
    const isNoted =
      lastUsedAt !== null &&
      now.getTime() - Date.parse(lastUsedAt) < USE_NOTED_EVERY_MS
    if (isNoted) return
    try {
      await agents.markUsed(id, now.toISOString())
    } catch (error) {
      logger.warn('When an agent was last used could not be saved', {
        agentId: id,
        detail: error instanceof Error ? error.message : String(error),
      })
    }
  }
}

function isForTools(scope: string): boolean {
  return scope === AgentScope.Read || scope === AgentScope.Write
}

/** Whether a token is from before the agent was removed and approved again. Tokens count in whole seconds. */
function isOlderThan({ issuedAt }: AgentToken, agent: AgentRecord): boolean {
  return issuedAt < Math.floor(Date.parse(agent.approvedAt) / 1000)
}
