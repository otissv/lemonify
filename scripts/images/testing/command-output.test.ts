// @vitest-environment node
import { setTimeout as wait } from 'node:timers/promises'

import { expect, it } from 'vitest'

import { outputOf } from './command-output.ts'

it('gives back what the command printed', async () => {
  const printed = await outputOf(async () => {
    console.log('first')
    await wait(1)
    console.log('second')
  })
  expect(printed).toBe('first\nsecond')
})

it('leaves out what a command still running from before prints', async () => {
  const leftRunning = outputOf(async () => {
    await wait(10)
    console.log('Acquire connection error')
  })
  const printed = await outputOf(async () => {
    console.log('{}')
    await wait(30)
  })
  expect(printed).toBe('{}')
  expect(await leftRunning).toBe('Acquire connection error')
})
