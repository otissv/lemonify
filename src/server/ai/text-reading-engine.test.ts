// @vitest-environment node
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'
import sharp from 'sharp'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { textReadingManifest } from '@/lib/ai/text-reading-catalogue'
import type { TextScript } from '@/lib/ai/text-reading-catalogue'

import { AiEngineError } from './ai-engine.ts'
import { UnreadablePictureError } from './picture-input.ts'
import {
  OnnxTextReadingEngine,
  readerCharacters,
} from './text-reading-engine.ts'
import type {
  TextDetectorSession,
  TextReaderSession,
  TextReadingSessions,
} from './text-reading-engine.ts'

const SIZE = 64
const DICTIONARY = 'a\nb\nc\n'
const CHARACTERS = readerCharacters(DICTIONARY)

/** A text map with a line across rows 8 to 15 and another across rows 40 to 47. */
function twoLines(width: number, height: number): Float32Array {
  const map = new Float32Array(width * height)
  for (const top of [8, 40])
    for (let y = top; y < top + 8; y += 1)
      for (let x = 8; x < width - 8; x += 1) map[y * width + x] = 0.9
  return map
}

/** Scores spelling the characters at the given indices, each step sure by `sure`. */
function spelling(indices: number[], sure = 0.99): Float32Array {
  const scores = new Float32Array(indices.length * CHARACTERS.length).fill(
    (1 - sure) / (CHARACTERS.length - 1),
  )
  indices.forEach((index, step) => {
    scores[step * CHARACTERS.length + index] = sure
  })
  return scores
}

class FakeDetector implements TextDetectorSession {
  released = false
  run(
    _planes: Float32Array,
    width: number,
    height: number,
  ): Promise<Float32Array> {
    return Promise.resolve(twoLines(width, height))
  }
  release(): Promise<void> {
    this.released = true
    return Promise.resolve()
  }
}

class FakeReader implements TextReaderSession {
  released = false
  readonly widths: number[] = []
  constructor(readonly answers: Float32Array[]) {}
  run(_planes: Float32Array, width: number): Promise<Float32Array> {
    this.widths.push(width)
    return Promise.resolve(
      this.answers[this.widths.length - 1] ?? spelling([1]),
    )
  }
  release(): Promise<void> {
    this.released = true
    return Promise.resolve()
  }
}

let directory: string
let picture: string

beforeEach(async () => {
  directory = await mkdtemp(path.join(os.tmpdir(), 'text-reading-'))
  picture = path.join(directory, 'page.png')
  await sharp({
    create: { width: SIZE, height: SIZE, channels: 3, background: '#ffffff' },
  })
    .png()
    .toFile(picture)
})

afterEach(async () => {
  await rm(directory, { recursive: true, force: true })
})

const THREADS = 3

function engineWith(
  reader: FakeReader,
  overrides: Partial<TextReadingSessions> = {},
) {
  const detector = new FakeDetector()
  const loads = { detector: 0, reader: 0, installs: [] as string[] }
  const threads: number[] = []
  const sessions: TextReadingSessions = {
    detector: async (_file, given) => {
      loads.detector += 1
      threads.push(given)
      return detector
    },
    reader: async (_file, given) => {
      loads.reader += 1
      threads.push(given)
      return reader
    },
    ...overrides,
  }
  const engine = new OnnxTextReadingEngine({
    modelsRoot: directory,
    installDetector: async () => 'det.onnx',
    installScript: async (_root: string, script: TextScript) => {
      loads.installs.push(script.id)
      return { reader: `${script.id}.onnx`, dictionary: `${script.id}.txt` }
    },
    readDictionary: async () => DICTIONARY,
    sessions,
    threads: THREADS,
  })
  return { engine, detector, loads, threads }
}

describe('readerCharacters', () => {
  it('puts the blank first and the space last, around the dictionary lines', () => {
    expect(readerCharacters('x\r\ny\n')).toEqual(['', 'x', 'y', ' '])
  })
})

describe('OnnxTextReadingEngine', () => {
  it('reads each line the finder finds, top to bottom, one per line', async () => {
    const reader = new FakeReader([spelling([1, 0, 2]), spelling([3, 4, 1])])
    const { engine } = engineWith(reader)
    await expect(engine.read(picture, 'latin')).resolves.toBe('ab\nc a')
    expect(reader.widths.length).toBe(2)
  })

  it('leaves out lines read with little confidence or with no letter or digit', async () => {
    const reader = new FakeReader([spelling([1], 0.5), spelling([4])])
    const { engine } = engineWith(reader)
    await expect(engine.read(picture, 'latin')).resolves.toBe('')
  })

  it('loads each model once and releases them on close', async () => {
    const reader = new FakeReader([])
    const { engine, detector, loads } = engineWith(reader)
    await engine.read(picture, 'latin')
    await engine.read(picture, 'latin')
    expect(loads).toEqual({ detector: 1, reader: 1, installs: ['latin'] })
    await engine.close()
    expect(detector.released).toBe(true)
    expect(reader.released).toBe(true)
  })

  it('loads each model with the threads the engine was given', async () => {
    const { engine, threads } = engineWith(new FakeReader([]))
    await engine.read(picture, 'latin')
    expect(threads).toEqual([THREADS, THREADS])
  })

  it("loads another script's reader the first time that script is asked for", async () => {
    const { engine, loads } = engineWith(new FakeReader([]))
    await engine.read(picture, 'latin')
    await engine.read(picture, 'english')
    expect(loads.installs).toEqual(['latin', 'english'])
  })

  it('refuses a script the catalogue does not list', async () => {
    const { engine } = engineWith(new FakeReader([]))
    await expect(engine.read(picture, 'klingon')).rejects.toBeInstanceOf(
      AiEngineError,
    )
  })

  it('reports a picture it cannot open', async () => {
    const broken = path.join(directory, 'broken.png')
    await writeFile(broken, 'not a picture')
    const { engine } = engineWith(new FakeReader([]))
    await expect(engine.read(broken, 'latin')).rejects.toBeInstanceOf(
      UnreadablePictureError,
    )
  })

  it('reports a model that cannot load, and tries again next time', async () => {
    let tries = 0
    const { engine } = engineWith(new FakeReader([]), {
      detector: async () => {
        tries += 1
        throw new Error('no file')
      },
    })
    await expect(engine.read(picture, 'latin')).rejects.toBeInstanceOf(
      AiEngineError,
    )
    await expect(engine.read(picture, 'latin')).rejects.toBeInstanceOf(
      AiEngineError,
    )
    expect(tries).toBe(2)
  })

  it('reports a reader whose scores do not match its dictionary', async () => {
    const reader = new FakeReader([new Float32Array(CHARACTERS.length + 1)])
    const { engine } = engineWith(reader)
    await expect(engine.read(picture, 'latin')).rejects.toBeInstanceOf(
      AiEngineError,
    )
  })

  it('uses the pinned catalogue by default', () => {
    expect(textReadingManifest().defaultScript).toBe('latin')
  })
})
