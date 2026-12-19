import { readFile } from 'node:fs/promises'
import sharp from 'sharp'

import { installTextDetector, installTextScript } from '@/lib/ai/onnx-models'
import type { TextScriptPaths } from '@/lib/ai/onnx-models'
import { textReadingManifest } from '@/lib/ai/text-reading-catalogue'
import type {
  TextReadingManifest,
  TextScript,
} from '@/lib/ai/text-reading-catalogue'

import { AiEngineError } from './ai-engine.ts'
import { Lazy } from './lazy.ts'
import { UnreadablePictureError } from './picture-input.ts'
import { onnxRuntimeTextSessions } from './text-reading-session.ts'
import {
  decodeLine,
  findLines,
  keepsLine,
  orderLines,
  toPlanes,
} from './text-lines.ts'
import type { LineBox } from './text-lines.ts'

const FAILED = 'Reading the text in a picture failed.'
const RGB = 3
/** A line taller than this many times its width is read turned a quarter, as PaddleOCR does. */
const UPRIGHT_LINE = 1.5
const READER_MEAN: readonly [number, number, number] = [0.5, 0.5, 0.5]
const READER_STD: readonly [number, number, number] = [0.5, 0.5, 0.5]

/** The text finder, loaded: gives how likely each pixel of the planes is text. */
export interface TextDetectorSession {
  run(
    planes: Float32Array,
    width: number,
    height: number,
  ): Promise<Float32Array>
  release(): Promise<void>
}

/** A script's reader, loaded: gives the scores of every character at each step along a line. */
export interface TextReaderSession {
  run(planes: Float32Array, width: number): Promise<Float32Array>
  release(): Promise<void>
}

/** Loads the text finder and the readers (AI tools decision 92), on the CPU (decision 94). */
export interface TextReadingSessions {
  detector(file: string, threads: number): Promise<TextDetectorSession>
  reader(file: string, threads: number): Promise<TextReaderSession>
}

/** Reads the text in pictures (AI tools decisions 92 to 94). */
export interface TextReadingEngine {
  /** The lines of text in the picture file, in reading order, one per line; empty when it has none. */
  read(file: string, scriptId: string): Promise<string>
  close(): Promise<void>
}

export type OnnxTextReadingEngineOptions = {
  /** Where the models are downloaded to and kept (`ONNX_MODELS_ROOT`). */
  modelsRoot: string
  /** The threads each model may work with. */
  threads: number
  /** The pinned catalogue unless a test gives its own. */
  manifest?: TextReadingManifest
  installDetector?: (root: string) => Promise<string>
  installScript?: (root: string, script: TextScript) => Promise<TextScriptPaths>
  sessions?: TextReadingSessions
  readDictionary?: (file: string) => Promise<string>
}

type Reader = { session: TextReaderSession; characters: string[] }
type Picture = { rgb: Buffer; width: number; height: number }

function failed(detail: string, cause: unknown): AiEngineError {
  const reason = cause instanceof Error ? cause.message : String(cause)
  return new AiEngineError(FAILED, { cause, detail: `${detail} ${reason}` })
}

/** The reader's characters: the blank, then the dictionary's lines, then the space. */
export function readerCharacters(dictionary: string): string[] {
  const lines = dictionary.split(/\r?\n/)
  if (lines.at(-1) === '') lines.pop()
  return ['', ...lines, ' ']
}

async function rawPicture(file: string): Promise<Picture> {
  const { data, info } = await sharp(file)
    .rotate()
    .flatten({ background: '#ffffff' })
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true })
    .catch((error: unknown) => {
      throw new UnreadablePictureError({ cause: error })
    })
  if (info.channels !== RGB) throw new UnreadablePictureError()
  return { rgb: data, width: info.width, height: info.height }
}

async function resized(
  picture: Picture,
  width: number,
  height: number,
  box?: LineBox,
): Promise<Buffer> {
  let image = sharp(picture.rgb, {
    raw: { width: picture.width, height: picture.height, channels: RGB },
  })
  if (box !== undefined)
    image = image.extract({
      left: box.left,
      top: box.top,
      width: box.width,
      height: box.height,
    })
  if (box !== undefined && box.height > box.width * UPRIGHT_LINE)
    image = sharp(await image.rotate(-90).raw().toBuffer(), {
      raw: { width: box.height, height: box.width, channels: RGB },
    })
  return image.resize(width, height, { fit: 'fill' }).raw().toBuffer()
}

/** A line's box in the picture's own pixels, whole and inside it. */
function inPicture(
  box: LineBox,
  scaleX: number,
  scaleY: number,
  picture: Picture,
): LineBox | null {
  const left = Math.max(0, Math.floor(box.left * scaleX))
  const top = Math.max(0, Math.floor(box.top * scaleY))
  const right = Math.min(
    picture.width,
    Math.ceil((box.left + box.width) * scaleX),
  )
  const bottom = Math.min(
    picture.height,
    Math.ceil((box.top + box.height) * scaleY),
  )
  if (right - left < 2 || bottom - top < 2) return null
  return { left, top, width: right - left, height: bottom - top }
}

/**
 * Text reading's engine (AI tools decisions 92 to 94): PaddleOCR's small
 * text finder and a script's PP-OCRv5 reader on ONNX Runtime on the CPU.
 * The finder looks at the picture shrunk to at most `longestSide`; each line
 * it finds is cut from the full-size picture and read on its own, so small
 * text on a page is read at full detail. Lines read with little confidence,
 * or holding no letter or digit, are left out. Each model is downloaded and
 * loaded once, when it is first needed.
 */
export class OnnxTextReadingEngine implements TextReadingEngine {
  readonly #manifest: TextReadingManifest
  readonly #options: OnnxTextReadingEngineOptions
  readonly #detector: Lazy<TextDetectorSession>
  readonly #readers = new Map<string, Lazy<Reader>>()
  readonly #sessions: TextReadingSessions

  constructor(options: OnnxTextReadingEngineOptions) {
    this.#options = options
    this.#manifest = options.manifest ?? textReadingManifest()
    this.#sessions = options.sessions ?? onnxRuntimeTextSessions
    const install = options.installDetector ?? installTextDetector
    this.#detector = new Lazy(async () =>
      this.#sessions.detector(
        await install(options.modelsRoot),
        options.threads,
      ),
    )
  }

  async read(file: string, scriptId: string): Promise<string> {
    const script = this.#manifest.scripts.find(({ id }) => id === scriptId)
    if (script === undefined)
      throw new AiEngineError(FAILED, {
        detail: `There is no text reading script ${scriptId}.`,
      })
    const picture = await rawPicture(file)
    const detector = await this.#load(this.#detector)
    const reader = await this.#load(this.#reader(script))
    try {
      const lines = await this.#findLines(picture, detector)
      const kept: string[] = []
      for (const box of lines) {
        const line = await this.#readLine(picture, box, reader)
        if (keepsLine(line, this.#manifest.reader.minConfidence))
          kept.push(line.text.trim())
      }
      return kept.join('\n')
    } catch (error) {
      if (error instanceof AiEngineError) throw error
      throw failed('PaddleOCR failed.', error)
    }
  }

  async close(): Promise<void> {
    const detector = await this.#detector.take()
    await detector?.release()
    for (const lazy of this.#readers.values())
      await (await lazy.take())?.session.release()
    this.#readers.clear()
  }

  async #findLines(
    picture: Picture,
    detector: TextDetectorSession,
  ): Promise<LineBox[]> {
    const { longestSide, multiple, mean, std } = this.#manifest.detector
    const scale = Math.min(
      1,
      longestSide / Math.max(picture.width, picture.height),
    )
    const width = Math.max(
      multiple,
      Math.round((picture.width * scale) / multiple) * multiple,
    )
    const height = Math.max(
      multiple,
      Math.round((picture.height * scale) / multiple) * multiple,
    )
    const planes = toPlanes(
      await resized(picture, width, height),
      width,
      height,
      mean,
      std,
    )
    const map = await detector.run(planes, width, height)
    const boxes: LineBox[] = []
    for (const found of findLines(
      map,
      width,
      height,
      this.#manifest.detector,
    )) {
      const box = inPicture(
        found,
        picture.width / width,
        picture.height / height,
        picture,
      )
      if (box !== null) boxes.push(box)
    }
    return orderLines(boxes)
  }

  async #readLine(picture: Picture, box: LineBox, reader: Reader) {
    const { height, maxWidth } = this.#manifest.reader
    const upright = box.height > box.width * UPRIGHT_LINE
    const [across, up] = upright
      ? [box.height, box.width]
      : [box.width, box.height]
    const width = Math.min(
      maxWidth,
      Math.max(8, Math.ceil((height * across) / up)),
    )
    const planes = toPlanes(
      await resized(picture, width, height, box),
      width,
      height,
      READER_MEAN,
      READER_STD,
    )
    const scores = await reader.session.run(planes, width)
    if (scores.length === 0 || scores.length % reader.characters.length !== 0)
      throw new AiEngineError(FAILED, {
        detail: `The reader gave ${scores.length} scores, which is not whole steps of its ${reader.characters.length} characters; its dictionary does not match it.`,
      })
    return decodeLine(scores, reader.characters)
  }

  #reader(script: TextScript): Lazy<Reader> {
    const known = this.#readers.get(script.id)
    if (known !== undefined) return known
    const { modelsRoot } = this.#options
    const install = this.#options.installScript ?? installTextScript
    const readDictionary =
      this.#options.readDictionary ?? ((file: string) => readFile(file, 'utf8'))
    const lazy = new Lazy(async () => {
      const paths = await install(modelsRoot, script)
      const characters = readerCharacters(
        await readDictionary(paths.dictionary),
      )
      const session = await this.#sessions.reader(
        paths.reader,
        this.#options.threads,
      )
      return { session, characters }
    })
    this.#readers.set(script.id, lazy)
    return lazy
  }

  async #load<T>(lazy: Lazy<T>): Promise<T> {
    try {
      return await lazy.get()
    } catch (error) {
      throw failed(
        `The text reading models could not be loaded. Check that ${this.#options.modelsRoot} can be written and the model files downloaded.`,
        error,
      )
    }
  }
}
