// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { alertEmail } from './alert-email.ts'

describe('the email about alerts', () => {
  it('says what started and what is over, and where', () => {
    const { subject, text, html } = alertEmail('server one', [
      { isOver: false, text: 'GET /a <is> slow.' },
      { isOver: true, text: 'Exports fail.' },
    ])
    expect(subject).toBe('Lemonify: 2 alerts')
    expect(text).toBe(
      'From server one:\n\nStarted: GET /a <is> slow.\nOver: Exports fail.',
    )
    expect(html).toContain('Started: GET /a &lt;is&gt; slow.')
    expect(html).not.toContain('<is>')
  })
})
