import { ActivityAction, Through } from '@/features/activity/activity'
import type {
  ActivityEvent,
  ActivityView,
  DeletedKind,
} from '@/features/activity/activity'
import { KeyAccess } from '@/features/api-keys/api-key'

const KINDS: Readonly<Record<DeletedKind, string>> = {
  document: 'documents',
  workflow: 'workflows',
  run: 'workflow runs',
  image: 'images',
  lut: 'LUTs',
  result: 'results',
}

const ALLOWED: Readonly<Record<KeyAccess, string>> = {
  [KeyAccess.Read]: 'to read only',
  [KeyAccess.Full]: 'with full access',
}

const COUNT = new Intl.NumberFormat('en')

/** What was done, as the website and the command line say it. */
export function describeActivity(event: ActivityEvent): string {
  switch (event.action) {
    case ActivityAction.SignedIn:
      return 'Signed in'
    case ActivityAction.ApiKeyMade:
      return `Made the API key ${event.name}, ${ALLOWED[event.access]}`
    case ActivityAction.ApiKeyCancelled:
      return `Cancelled the API key ${event.name}`
    case ActivityAction.AgentApproved:
      return `Approved the agent ${event.name}, ${ALLOWED[event.access]}`
    case ActivityAction.AgentRemoved:
      return `Removed the agent ${event.name}`
    case ActivityAction.Deleted:
      return `Deleted ${COUNT.format(event.count)} ${KINDS[event.kind]}`
    case ActivityAction.WebhookMade:
      return `Made the webhook ${event.name}`
    case ActivityAction.WebhookRemoved:
      return `Removed the webhook ${event.name}`
  }
}

/** What it was done through, to put after what was done. */
export function describeThrough({
  through,
  by,
}: Pick<ActivityView, 'through' | 'by'>): string {
  switch (through) {
    case Through.Website:
      return 'on the website'
    case Through.CommandLine:
      return 'on the command line'
    case Through.ApiKey:
      return `with the API key ${by?.name ?? ''}`.trim()
    case Through.Agent:
      return `by the agent ${by?.name ?? ''}`.trim()
  }
}
