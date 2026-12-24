import type { RealtimeEvent } from '@/features/realtime/realtime-events'

import { currentTab } from '../http/request-scope.ts'
import type { ChangePublisher } from './change-publisher.ts'

/** What a tab learns of its own change from the reply to its request, so it need not read it again (decision 7 of the server data to-do). */
const ANSWERED = [
  'documents.changed',
  'document.updated',
  'workflows.changed',
  'workflow.updated',
  'recipe.updated',
  'run.changed',
  'keybindings.changed',
  'sources.changed',
  'captions.changed',
  'luts.changed',
  'api-keys.changed',
  'agents.changed',
  'webhooks.changed',
] as const

type AnsweredEvent = Extract<RealtimeEvent, { type: (typeof ANSWERED)[number] }>

function isAnswered(event: RealtimeEvent): event is AnsweredEvent {
  return ANSWERED.some((type) => type === event.type)
}

/** Says which tab made a change, so that tab can tell it from another's. */
export class TabPublisher implements ChangePublisher {
  readonly #inner: ChangePublisher

  constructor(inner: ChangePublisher) {
    this.#inner = inner
  }

  publish(userId: string, event: RealtimeEvent): void {
    const tab = currentTab()
    this.#inner.publish(
      userId,
      tab !== undefined && isAnswered(event) ? { ...event, tab } : event,
    )
  }
}
