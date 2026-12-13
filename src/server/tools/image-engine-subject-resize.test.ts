import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'

import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { EngineTargetKind, SharpImageEngine } from './image-engine.ts'

const engine = new SharpImageEngine()
const WIDTH = 400
const HEIGHT = 200
const SUBJECT = { left: 300, top: 80, width: 40, height: 40 }
let directory: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(tmpdir(), 'lemonify-subject-resize-'))
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

/** Grey, with a red square at `SUBJECT`, far from the middle. */
async function picture(file: string): Promise<void> {
  const data = Buffer.alloc(WIDTH * HEIGHT * 3, 128)
  for (let y = SUBJECT.top; y < SUBJECT.top + SUBJECT.height; y += 1)
    for (let x = SUBJECT.left; x < SUBJECT.left + SUBJECT.width; x += 1) {
      const at = (y * WIDTH + x) * 3
      data[at] = 255
      data[at + 1] = 0
      data[at + 2] = 0
    }
  await sharp(data, { raw: { width: WIDTH, height: HEIGHT, channels: 3 } })
    .png()
    .toFile(file)
}

/** U²-Net's matte of that picture: the square white, at a quarter of the size, as a model's small output is stretched. */
async function matte(file: string): Promise<void> {
  const width = WIDTH / 4
  const height = HEIGHT / 4
  const data = Buffer.alloc(width * height)
  for (let y = SUBJECT.top / 4; y < (SUBJECT.top + SUBJECT.height) / 4; y += 1)
    data.fill(
      255,
      y * width + SUBJECT.left / 4,
      y * width + (SUBJECT.left + SUBJECT.width) / 4,
    )
  await sharp(data, { raw: { width, height, channels: 1 } })
    .png()
    .toFile(file)
}

async function render(
  matteFile: string,
): Promise<{ data: Buffer; width: number; height: number }> {
  const input = path.join(directory, 'in.png')
  const output = path.join(directory, 'out.png')
  await picture(input)
  await engine.render({
    input: { kind: 'file', path: input },
    steps: [
      {
        kind: 'subject-resize',
        options: { width: 100, height: 100 },
        matte: matteFile,
      },
    ],
    target: { kind: EngineTargetKind.Intermediate },
    output,
  })
  const { data, info } = await sharp(output)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
  return { data, width: info.width, height: info.height }
}

function redPixels(data: Buffer): number {
  let red = 0
  for (let at = 0; at < data.length; at += 3)
    if ((data[at] ?? 0) > 200 && (data[at + 1] ?? 0) < 60) red += 1
  return red
}

describe('a resize to the subject, which a Subject (AI) resize draws (AI tools decisions 57 and 59)', () => {
  it('crops to the size asked for around the subject the matte shows', async () => {
    const file = path.join(directory, 'matte.png')
    await matte(file)
    const { data, width, height } = await render(file)
    expect({ width, height }).toEqual({ width: 100, height: 100 })
    expect(redPixels(data)).toBeGreaterThan(300)
  })

  it('crops as a plain cover resize would when the matte shows no subject', async () => {
    const file = path.join(directory, 'dark.png')
    await sharp(Buffer.alloc(16), { raw: { width: 4, height: 4, channels: 1 } })
      .png()
      .toFile(file)
    const { width, height } = await render(file)
    expect({ width, height }).toEqual({ width: 100, height: 100 })
  })
})
