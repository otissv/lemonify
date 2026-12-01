import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { createSharpStep } from '@/features/pipeline/pipeline'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'

const engine = new SharpImageEngine()
let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-stand-in-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

describe('the scale step an AI stand-in draws (decision 7 of the browser preview to-do)', () => {
  it('scales the picture as it stands by the factor, and the steps after it act on the scaled picture', async () => {
    const input = path.join(directory, 'in.png')
    await sharp({
      create: { width: 10, height: 6, channels: 3, background: '#ff0000' },
    })
      .png()
      .toFile(input)

    const output = await engine.render({
      input: { kind: 'file', path: input },
      steps: [
        { kind: 'scale', factor: 4 },
        createSharpStep('extend', { right: 2, background: '#00ff00' }),
      ],
      target: { kind: EngineTargetKind.Intermediate },
      output: path.join(directory, 'out.png'),
    })

    expect(output).toMatchObject({ width: 42, height: 24 })
  })
})
