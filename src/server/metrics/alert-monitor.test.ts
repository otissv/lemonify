// @vitest-environment node
import { beforeEach, describe, expect, it } from 'vitest'

import { MemoryAlertStateDao } from '../dao/memory/alert-state-dao.ts'
import { RecordingEmailSender } from '../email/email-sender.ts'
import { MemoryLogger } from '../http/logger.ts'
import { FixedClock } from '../testing/fakes.ts'
import { AlertMonitor } from './alert-monitor.ts'
import type { Alert } from './alert-rules.ts'

const SLOW: Alert = { key: 'slow GET /a', text: 'GET /a is slow.' }
const FAILED: Alert = { key: 'failed export', text: 'Exports fail.' }
const TO = 'ops@example.com'

let found: Alert[]
let email: RecordingEmailSender
let logger: MemoryLogger
let states: MemoryAlertStateDao

function monitor(to: string | null = TO): AlertMonitor {
  return new AlertMonitor({
    source: 'server one',
    find: async () => found,
    states,
    email: to === null ? null : { sender: email, to },
    logger,
    clock: new FixedClock(),
  })
}

function subjects(): string[] {
  return email.sent.map(({ subject }) => subject)
}

beforeEach(() => {
  found = []
  email = new RecordingEmailSender()
  logger = new MemoryLogger()
  states = new MemoryAlertStateDao()
})

describe('an alert', () => {
  it('is logged and emailed once when it starts, however long it lasts', async () => {
    const watching = monitor()
    found = [SLOW]
    await watching.check()
    await watching.check()
    expect(logger.lines).toEqual([
      {
        level: 'error',
        message: 'Alert',
        fields: { source: 'server one', key: SLOW.key, detail: SLOW.text },
      },
    ])
    expect(subjects()).toEqual(['Lemonify alert: GET /a is slow.'])
    expect(email.sent[0]).toMatchObject({ to: TO })
    expect(email.sent[0]?.text).toContain('server one')
  })

  it('is over after three checks in a row without it, and then told once more', async () => {
    const watching = monitor()
    found = [SLOW]
    await watching.check()
    found = []
    await watching.check()
    await watching.check()
    found = [SLOW]
    await watching.check()
    found = []
    await watching.check()
    await watching.check()
    expect(subjects()).toHaveLength(1)
    await watching.check()
    await watching.check()
    expect(subjects()).toEqual([
      'Lemonify alert: GET /a is slow.',
      'Lemonify alert over: GET /a is slow.',
    ])
    expect(logger.lines.at(-1)).toMatchObject({
      level: 'info',
      message: 'Alert over',
    })
  })

  it('shares one email with the others found at the same time', async () => {
    found = [SLOW, FAILED]
    await monitor().check()
    expect(subjects()).toEqual(['Lemonify: 2 alerts'])
    expect(email.sent[0]?.text).toContain(SLOW.text)
    expect(email.sent[0]?.text).toContain(FAILED.text)
  })

  it('is told by one of two servers that watch the same thing', async () => {
    found = [FAILED]
    const [one, two] = [monitor(), monitor()]
    await one.check()
    await two.check()
    expect(subjects()).toHaveLength(1)
  })

  it('is emailed at the next check when the email could not be sent', async () => {
    const watching = monitor()
    found = [SLOW]
    email.failWith = new Error('Resend could not be reached.')
    await watching.check()
    expect(logger.lines.at(-1)).toMatchObject({
      level: 'error',
      message: 'An alert could not be emailed',
    })
    email.failWith = undefined
    found = [SLOW, FAILED]
    await watching.check()
    await watching.check()
    expect(subjects()).toEqual(['Lemonify: 2 alerts'])
  })

  it('is only logged when nobody is to be emailed', async () => {
    found = [SLOW]
    await monitor(null).check()
    expect(email.sent).toEqual([])
    expect(logger.lines).toHaveLength(1)
  })
})
