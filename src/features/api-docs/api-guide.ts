import { MCP_PATH } from '@/features/agents/agent-addresses'
import { API_PREFIX } from '@/features/api/api-address'
import {
  IDEMPOTENCY_KEY_HEADER,
  RATE_LIMIT_HEADER,
  RATE_LIMIT_POLICY_HEADER,
  REQUEST_ID_HEADER,
  RETRY_AFTER_HEADER,
} from '@/features/api/endpoint'
import { ERROR_CODES } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'

/** A part of the guide. In its words, what is between backticks is code. */
export type GuideBlock =
  | { kind: 'text'; text: string }
  | { kind: 'list'; items: ReadonlyArray<string> }
  | { kind: 'code'; code: string }
  /** Every error code, with its status and what it means. */
  | { kind: 'error-codes' }

export type GuideSection = {
  /** Names the section in the page's address. */
  id: string
  title: string
  blocks: ReadonlyArray<GuideBlock>
}

export type ErrorCodeRow = { code: ErrorCode; status: number; meaning: string }

/** Every error code, by status. */
export function errorCodeRows(): ErrorCodeRow[] {
  const rows: ErrorCodeRow[] = []
  for (const [code, error] of Object.entries(ERROR_CODES)) {
    rows.push({ code: code as ErrorCode, ...error })
  }
  return rows.sort((a, b) => a.status - b.status)
}

const DOCUMENTS = `"$LEMONIFY_URL${API_PREFIX}/documents"`
const SIGNED = '-H "Authorization: Bearer $LEMONIFY_KEY"'

const WEBHOOK_BODY = `{
  "type": "job.finished",
  "timestamp": "2026-01-31T09:30:00.000Z",
  "data": {
    "id": "6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b11",
    "kind": "export",
    "state": "done",
    "error": null,
    "documentId": "7a2d7d5f-1f54-4b9a-8b68-3e3a1a9a3c22",
    "resultId": "0b0f6c1e-5d0e-4c53-9a53-1f3c7f0a7d11"
  }
}`

const CHECK_SIGNATURE = `import { createHmac, timingSafeEqual } from 'node:crypto'

function isFromLemonify(headers, body, secret) {
  const id = headers['webhook-id']
  const timestamp = headers['webhook-timestamp']
  const key = Buffer.from(secret.slice('whsec_'.length), 'base64')
  const expected = createHmac('sha256', key)
    .update(\`\${id}.\${timestamp}.\${body}\`)
    .digest()
  const signature = String(headers['webhook-signature'])
  const given = Buffer.from(signature.slice('v1,'.length), 'base64')
  const isRecent = Math.abs(Date.now() / 1000 - Number(timestamp)) < 300
  return (
    isRecent &&
    given.length === expected.length &&
    timingSafeEqual(given, expected)
  )
}`

/**
 * How to use the API: the one text that the OpenAPI document carries, and so
 * the command line prints, and that the website shows above the endpoints.
 */
export const API_GUIDE: ReadonlyArray<GuideSection> = [
  {
    id: 'signing-in',
    title: 'Signing in',
    blocks: [
      {
        kind: 'text',
        text: 'An app or script signs in with an API key. Make one on the website under Account, API keys, or with `api-key create` on the command line, and send it with every request:',
      },
      {
        kind: 'code',
        code: `curl ${SIGNED} ${DOCUMENTS}`,
      },
      {
        kind: 'list',
        items: [
          'The key is shown once. If you lose it, cancel it and make another.',
          'A read only key can read everything that is yours and change nothing. A key with full access can do all that you can, but for what follows.',
          'No key can make, list or cancel keys, see or remove agents, see or change webhooks, see your activity, or change your account. Only you can, signed in.',
          'Keep the key on a server or your own machine. A page in a browser would show it to every visitor, so the API does not answer pages of other websites.',
          'A key works until you cancel it, also after you change your password. A cancelled key stops working at once.',
        ],
      },
      {
        kind: 'text',
        text: `An AI agent needs no key. Give its app \`$LEMONIFY_URL${MCP_PATH}\`, its address for MCP, and approve it when it asks. It signs in with OAuth, and must publish a client ID metadata document. Its tools are described there and not on this page.`,
      },
    ],
  },
  {
    id: 'requests',
    title: 'Requests and answers',
    blocks: [
      {
        kind: 'text',
        text: `Every address starts with \`${API_PREFIX}\`. Bodies and answers are JSON, but for files, which are sent as they are with their own \`Content-Type\`. Times are in UTC, such as \`2026-01-31T09:30:00.000Z\`. Every answer carries \`${REQUEST_ID_HEADER}\`; name it when you report a problem.`,
      },
      {
        kind: 'text',
        text: 'Pass over what your app does not know: a new field, or a new kind of layer, step or change, can appear at any time. A change that would break an app gets a new version, and the old one keeps working for 6 months after it.',
      },
      {
        kind: 'text',
        text: 'A change to something names the `revision` it was made on, which you get when you read it; a document’s name and place in the list have a `detailsRevision` of their own. If someone changed it meanwhile you get `out_of_date`: read it again and make the change on that.',
      },
    ],
  },
  {
    id: 'pages',
    title: 'Lists and pages',
    blocks: [
      {
        kind: 'text',
        text: 'A long list comes a page at a time, as `items` with `next` and `previous`. Give `next` as `after` to get the page that follows, until it is `null`. `before` with `previous` goes the other way.',
      },
      {
        kind: 'code',
        code: `curl ${SIGNED} "$LEMONIFY_URL${API_PREFIX}/documents?limit=100&sort=newest&after=$NEXT"`,
      },
      {
        kind: 'list',
        items: [
          '`limit` is 50 unless you say otherwise, and at most 100.',
          'A cursor belongs to one search and sort. Used with another, or changed, it is refused with `invalid_cursor`: start again from the first page.',
          'A cursor keeps its place while things are added and deleted.',
        ],
      },
    ],
  },
  {
    id: 'jobs',
    title: 'Work that takes a while',
    blocks: [
      {
        kind: 'text',
        text: 'Drawing a picture, exporting and AI tools are done in the background. The answer is a job, with status 202. Read `/jobs/{id}` every second or two until its `state` is `done`, `failed` or `cancelled`; `result` then says what it made, or `error` why it failed.',
      },
    ],
  },
  {
    id: 'webhooks',
    title: 'Webhooks',
    blocks: [
      {
        kind: 'text',
        text: 'Instead of asking how a job is getting on, have your app told. Make a webhook under Account, Webhooks, or with `webhook create` on the command line: an address that starts with `https://` and is on the public internet. It is sent a `POST` with a JSON body each time one of your exports, AI steps or workflow runs ends.',
      },
      { kind: 'code', code: WEBHOOK_BODY },
      {
        kind: 'list',
        items: [
          '`job.finished` is about a job: `state` is `done`, `failed` or `cancelled`, `error` says why it failed, and `resultId` is the file it made, if it made one. Read it at `/results/{id}/file`.',
          '`run.finished` is about a workflow run: its `id`, `number`, `workflowId` and `state`. The jobs of a run are not told one by one.',
          '`webhook.test` is sent when you ask for a test. Pass over a `type` you do not know.',
          'Answer with any status from 200 to 299 within 10 seconds, and do the work afterwards. An answer that sends us on to another address is not followed.',
          'A message that is not taken is sent again after 5 seconds, 30 seconds, 2 minutes, 10 minutes, 1 hour, 6 hours and 24 hours. When one is given up and none was taken since it was made, the webhook is turned off until you turn it on. Answer 410 to have it turned off at once.',
          'The same message can come twice, and messages can come out of order. `webhook-id` is the same each time a message is sent, so pass over one you had already.',
        ],
      },
      {
        kind: 'text',
        text: 'Anyone can send something to your address, so check that a message is from here before you act on it. Each is signed with the secret you were given when you made the webhook, by the Standard Webhooks specification, for which there are libraries in many languages. In Node, with the body as the very text that came:',
      },
      { kind: 'code', code: CHECK_SIGNATURE },
    ],
  },
  {
    id: 'retrying',
    title: 'Trying again',
    blocks: [
      {
        kind: 'list',
        items: [
          `After \`rate_limited\`, wait the seconds in \`${RETRY_AFTER_HEADER}\`, then send the request again.`,
          'After `internal_error`, `unavailable` or no answer at all, wait a second, then two, then four, and give up after a few tries.',
          'A `GET`, `PUT`, `PATCH` or `DELETE` can always be sent again: the worst it answers is `out_of_date` or `not_found`, since it was done the first time.',
          `A \`POST\` could do its work twice. Send an \`${IDEMPOTENCY_KEY_HEADER}\`, a new UUID for each thing to be done, and use the same one when you send it again: within 24 hours you get the first answer and nothing is done twice.`,
          'Any other refusal will be the same the next time. Change the request first.',
        ],
      },
      {
        kind: 'code',
        code: `curl ${SIGNED} -H "${IDEMPOTENCY_KEY_HEADER}: 0b0f6c1e-5d0e-4c53-9a53-1f3c7f0a7d11" \\
  -H "Content-Type: image/png" -H "X-File-Name: cat.png" \\
  --data-binary @cat.png "$LEMONIFY_URL${API_PREFIX}/images"`,
      },
    ],
  },
  {
    id: 'limits',
    title: 'Limits',
    blocks: [
      {
        kind: 'text',
        text: `Each key has limits of its own: on how many requests it sends, by their kind, and on the work they cause, of which an AI job takes far more than a rename. You can send many at once and then steadily. \`${RATE_LIMIT_POLICY_HEADER}\` says what the limits are and \`${RATE_LIMIT_HEADER}\` what is left of them.`,
      },
      {
        kind: 'text',
        text: 'How much you can keep, and how many jobs can wait, is counted for you and not for each key. Past that you get `limit_reached`; waiting does not help, but deleting something or letting jobs finish does.',
      },
    ],
  },
  {
    id: 'errors',
    title: 'Errors',
    blocks: [
      {
        kind: 'text',
        text: 'Every refusal and failure has the same shape. Act on `code`, which never changes its meaning. `error` is for people and may be reworded, and `field` is there when one value was wrong. Take a code you do not know by its status.',
      },
      {
        kind: 'code',
        code: `{
  "data": [],
  "error": "Give the key a name.",
  "code": "invalid_input",
  "field": "name",
  "requestId": "5f0c6f9e-3a52-4f0e-9c0b-8f1f6b1d2a77"
}`,
      },
      { kind: 'error-codes' },
    ],
  },
]

function blockMarkdown(block: GuideBlock): string {
  switch (block.kind) {
    case 'text':
      return block.text
    case 'list':
      return block.items.map((item) => `- ${item}`).join('\n')
    case 'code':
      return `\`\`\`\n${block.code}\n\`\`\``
    case 'error-codes': {
      const lines = ['| Status | Code | Meaning |', '| --- | --- | --- |']
      for (const { status, code, meaning } of errorCodeRows()) {
        lines.push(`| ${status} | \`${code}\` | ${meaning} |`)
      }
      return lines.join('\n')
    }
  }
}

/** The guide as Markdown, which is what a description in an OpenAPI document is. */
export function guideMarkdown(): string {
  const parts: string[] = []
  for (const { title, blocks } of API_GUIDE) {
    parts.push(`## ${title}`, ...blocks.map(blockMarkdown))
  }
  return parts.join('\n\n')
}
