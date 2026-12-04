import { describe, expect, it } from 'vitest'

import { parseBenchmarkOptions } from './engine-fps-options.ts'

const CREDENTIALS = {
  LEMONIFY_BENCH_EMAIL: 'a@example.com',
  LEMONIFY_BENCH_PASSWORD: 'secret-123',
}

describe('parseBenchmarkOptions', () => {
  it('runs both engines with 30 strokes on the dev server by default', () => {
    expect(parseBenchmarkOptions([], CREDENTIALS)).toEqual({
      engines: ['webgl2', 'webgpu'],
      strokes: 30,
      dragSeconds: 30,
      url: 'http://localhost:4000',
      executablePath: '/usr/bin/chromium',
      headless: false,
      log: 'benchmarks/engine-fps.jsonl',
      email: 'a@example.com',
      password: 'secret-123',
    })
  })

  it('takes one engine, a stroke count, a drag length, a URL, headless and a log', () => {
    const options = parseBenchmarkOptions(
      [
        '--engine',
        'webgpu',
        '--strokes',
        '5',
        '--drag-seconds',
        '12.5',
        '--url',
        'http://localhost:5000',
        '--headless',
        '--log',
        'elsewhere.jsonl',
      ],
      CREDENTIALS,
    )
    expect(options).toMatchObject({
      engines: ['webgpu'],
      strokes: 5,
      dragSeconds: 12.5,
      url: 'http://localhost:5000',
      headless: true,
      log: 'elsewhere.jsonl',
    })
  })

  it('refuses an unknown engine, naming the option', () => {
    expect(() =>
      parseBenchmarkOptions(['--engine', 'metal'], CREDENTIALS),
    ).toThrow(/--engine/)
  })

  it('refuses a stroke count that is not a positive whole number', () => {
    expect(() =>
      parseBenchmarkOptions(['--strokes', '0'], CREDENTIALS),
    ).toThrow(/--strokes/)
  })

  it('refuses a drag that is not a positive number of seconds', () => {
    expect(() =>
      parseBenchmarkOptions(['--drag-seconds', '0'], CREDENTIALS),
    ).toThrow(/--drag-seconds/)
    expect(() =>
      parseBenchmarkOptions(['--drag-seconds', 'long'], CREDENTIALS),
    ).toThrow(/--drag-seconds/)
  })

  it('refuses to run without the account to sign in with', () => {
    expect(() => parseBenchmarkOptions([], {})).toThrow(/LEMONIFY_BENCH_EMAIL/)
  })
})
