import { ACTIVITY_SORTS } from '../../../src/features/activity/activity.ts'
import type { ActivityView } from '../../../src/features/activity/activity.ts'
import {
  describeActivity,
  describeThrough,
} from '../../../src/features/activity/describe-activity.ts'
import { defineAppCommand } from '../app-command.ts'
import {
  PAGE_FLAGS,
  PAGE_SHAPE,
  PAGE_SYNOPSIS,
  pageHelp,
} from './list-flags.ts'

function lineOf(view: ActivityView): string {
  return `${view.at}  ${describeActivity(view.event)}, ${describeThrough(view)}`
}

export const activityListCommand = defineAppCommand({
  name: 'activity list',
  summary: 'List what was done with your account',
  synopsis: PAGE_SYNOPSIS,
  help: `Lists a page of what was done with your account, newest first: sign-ins, API
keys made and cancelled, agents approved and removed, webhooks made and
removed, and deletions of several things at once. Each says when, and whether
it was on the website, on the command line, with an API key or by an agent.
With --json it also has the ids of what was deleted, the first 100 of each
deletion, and of the request.

Options:
${pageHelp(`${ACTIVITY_SORTS.join(' (the default) or ')}, by when it was done`)}`,
  shape: { ...PAGE_SHAPE },
  flags: { ...PAGE_FLAGS },
  async run({ app, actor, options }) {
    const { sort, limit, after, before } = options
    const query = { sort, limit, after, before }
    const { items, next, previous } = await app.activity.list(actor, query)
    return { activity: items, next, previous }
  },
  format: ({ activity, next }) => {
    if (activity.length === 0) return 'Nothing yet.'
    const lines = activity.map(lineOf)
    if (next !== null) lines.push(`Next page: --after ${next}`)
    return lines.join('\n')
  },
})
