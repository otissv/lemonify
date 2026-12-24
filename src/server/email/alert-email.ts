import { escapeHtml } from './auth-emails.ts'
import type { AuthEmail } from './auth-emails.ts'

export type AlertNews = { isOver: boolean; text: string }

function subjectOf(news: ReadonlyArray<AlertNews>): string {
  const [only, ...others] = news
  if (only === undefined || others.length > 0) {
    return `Lemonify: ${news.length} alerts`
  }
  return `Lemonify alert${only.isOver ? ' over' : ''}: ${only.text}`
}

/** One email for all that was found at once, so an outage is not a hundred of them. */
export function alertEmail(
  source: string,
  news: ReadonlyArray<AlertNews>,
): AuthEmail {
  const lines = news.map(
    ({ isOver, text }) => `${isOver ? 'Over' : 'Started'}: ${text}`,
  )
  const items = lines.map((line) => `<li>${escapeHtml(line)}</li>`).join('')
  return {
    subject: subjectOf(news),
    text: [`From ${source}:`, '', ...lines].join('\n'),
    html: `<p>From ${escapeHtml(source)}:</p><ul>${items}</ul>`,
  }
}
