// @vitest-environment node
import { readFile, readdir } from 'node:fs/promises'
import path from 'node:path'

import { beforeAll, describe, expect, it } from 'vitest'
import { z } from 'zod'

import { apiContract } from '@/features/api/contract'
import { endpointMetaSchema } from '@/features/api/endpoint'

const SOURCE_DIR = path.resolve(import.meta.dirname, '../..')
const TYPESCRIPT_FILE = /\.tsx?$/
/** What runs on the server, and what only tests use. */
const NOT_WEBSITE = /^(?:server|test)\/|\.test\.|\/testing\//
const CLIENT_FILE = /-client\.ts$/
const QUERY_FILE = /-quer(?:y|ies)\.ts$/
const API_FILE = 'features/api/app-api.ts'

const EDITED =
  'opens the document, workflow or recipe handed to the editor store (decisions 1 and 9)'
const JOB = 'follows a Job until it ends, of which nothing is kept'
const FOR_A_CHANGE =
  'worked out for the one change being made, which saves it in the document'
const FOR_A_TOOL = 'pixels an AI tool in this browser works on once'
const PICTURE_BYTES =
  'the bytes of a picture or LUT, held by its loader and the browser cache'

/** What reads from the API without a query, and why it may. */
const READS_ALLOWED: Readonly<
  Record<string, Readonly<Record<string, string>>>
> = {
  'features/pipeline/pipeline-sync.ts': {
    getDocument: EDITED,
    getRecipe: EDITED,
    getWorkflow: EDITED,
  },
  'features/jobs/follow-job.ts': { getJob: JOB },
  'features/documents/ai-step-runs.ts': { pendingAiStepTool: FOR_A_CHANGE },
  'features/tools/measure-picture.ts': { requestPreview: FOR_A_CHANGE },
  'features/painting/bucket-overlay.tsx': { bucketStroke: FOR_A_CHANGE },
  'features/painting/selection-overlays.tsx': { wandArea: FOR_A_CHANGE },
  'features/painting/painting-actions.ts': { loadedMaskShape: FOR_A_CHANGE },
  'features/masks/mask-actions.ts': { transferredMask: FOR_A_CHANGE },
  'features/create-from/convert-layer.ts': {
    embeddedDocumentLayer: FOR_A_CHANGE,
    embeddedWorkflow: FOR_A_CHANGE,
  },
  'features/create-from/insert-workflow-dialog.tsx': {
    embeddedWorkflow: FOR_A_CHANGE,
  },
  'features/ai/click-select-run.ts': {
    queueClickSelectPreview: FOR_A_CHANGE,
    layerPicture: FOR_A_TOOL,
  },
  'features/ai/object-removal-run.ts': { layerPicture: FOR_A_TOOL },
  'features/ai/onnx-mask-run.ts': { layerPicture: FOR_A_TOOL },
  'features/ai/browser-ai-step-run.ts': { aiStepPicture: FOR_A_TOOL },
  'features/portrait-focus/portrait-depth-run.ts': {
    portraitPictureBefore: FOR_A_TOOL,
  },
}

/** What fetches an address itself, and why it may. */
const FETCHES_ALLOWED: Readonly<Record<string, string>> = {
  [API_FILE]: 'sends every request of the API client',
  'features/documents/load-picture.ts': PICTURE_BYTES,
  'features/luts/lut-loader.ts': PICTURE_BYTES,
  'features/luts/lut-tile-worker.ts': PICTURE_BYTES,
  'features/ai/click-select-run.ts': PICTURE_BYTES,
  'features/ai/browser-onnx.ts': 'the files of an AI model',
  'features/documents/download-document.ts': 'a file the person downloads',
}

const endpointSchema = z.object({
  '~orpc': z.object({ meta: endpointMetaSchema }),
})
const contractSchema = z.record(z.string(), z.record(z.string(), z.unknown()))

type Import = { from: string; names: ReadonlyArray<string> }

/** Whether the endpoint `appApi.<area>.<name>` only reads. */
function readsOnly(area: string, name: string): boolean {
  const endpoint = contractSchema.parse(apiContract)[area]?.[name]
  return endpointSchema.parse(endpoint)['~orpc'].meta.isRead
}

/** The functions a client file exports that call an endpoint that only reads. */
function readsOf(source: string): string[] {
  const reads: string[] = []
  const [, ...functions] = source.split(/^export (?:async )?function /m)
  for (const text of functions) {
    const name = /^\w+/.exec(text)?.[0]
    const calls = [...text.matchAll(/\bappApi\s*\.(\w+)\s*\.(\w+)/g)]
    const isRead = calls.some(([, area = '', call = '']) =>
      readsOnly(area, call),
    )
    if (name !== undefined && isRead) reads.push(name)
  }
  return reads
}

/** The values a file imports, each module by its path from `src`. */
function importsOf(file: string, source: string): Import[] {
  const imports: Import[] = []
  const statements = source.matchAll(
    /^(?:import|export)\s+(type\s)?([^'";]*?)\s*from\s+'([^']+)'/gm,
  )
  for (const [, type, what = '', from = ''] of statements) {
    if (type !== undefined) continue
    const names: string[] = []
    for (const named of what.replace(/[{}]/g, '').split(',')) {
      const [name = ''] = named.trim().split(/\s+as\s+/)
      if (name !== '' && !name.startsWith('type ')) names.push(name)
    }
    const module = from.startsWith('@/')
      ? from.slice(2)
      : path.posix.join(path.posix.dirname(file), from)
    imports.push({ from: module.replace(TYPESCRIPT_FILE, ''), names })
  }
  return imports
}

const sources = new Map<string, string>()

beforeAll(async () => {
  for (const file of await readdir(SOURCE_DIR, { recursive: true })) {
    if (!TYPESCRIPT_FILE.test(file) || NOT_WEBSITE.test(file)) continue
    sources.set(file, await readFile(path.join(SOURCE_DIR, file), 'utf8'))
  }
})

/** Each read outside a query, as `file: function`. */
function readsWithoutQuery(): string[] {
  const reads = new Map<string, ReadonlyArray<string>>()
  for (const [file, source] of sources) {
    if (!CLIENT_FILE.test(file)) continue
    reads.set(file.replace(TYPESCRIPT_FILE, ''), readsOf(source))
  }
  const found: string[] = []
  for (const [file, source] of sources) {
    if (CLIENT_FILE.test(file) || QUERY_FILE.test(file)) continue
    for (const { from, names } of importsOf(file, source)) {
      const reading = reads.get(from)
      if (reading === undefined) continue
      for (const name of names) {
        if (reading.includes(name) || name.startsWith('*')) {
          found.push(`${file}: ${name}`)
        }
      }
    }
  }
  return found.sort()
}

function allowedReads(): string[] {
  const allowed: string[] = []
  for (const [file, names] of Object.entries(READS_ALLOWED)) {
    for (const name of Object.keys(names)) allowed.push(`${file}: ${name}`)
  }
  return allowed.sort()
}

function filesWith(pattern: RegExp): string[] {
  const files: string[] = []
  for (const [file, source] of sources) {
    if (pattern.test(source)) files.push(file)
  }
  return files.sort()
}

describe('everything read from the server is a query (decision 1 of the server data to-do)', () => {
  it('finds the website and what its clients read', () => {
    expect(sources.size).toBeGreaterThan(500)
    const documents = sources.get('features/documents/documents-client.ts')
    expect(readsOf(documents ?? '')).toEqual(
      expect.arrayContaining(['getDocument', 'getDrawing', 'listDocuments']),
    )
    expect(readsOf(documents ?? '')).not.toContain('changeDocument')
  })

  it('in every component, hook and store: put a new read in a file of queries', () => {
    expect(readsWithoutQuery()).toEqual(allowedReads())
  })

  it('so only the clients and the files of queries call the API', () => {
    const others: string[] = []
    for (const file of filesWith(/\bappApi\b/)) {
      if (file === API_FILE) continue
      if (!CLIENT_FILE.test(file) && !QUERY_FILE.test(file)) others.push(file)
    }
    expect(others).toEqual([])
  })

  it('and nothing else fetches an address, but for pictures and files', () => {
    expect(filesWith(/(?<![\w.$])fetch\(/)).toEqual(
      Object.keys(FETCHES_ALLOWED).sort(),
    )
  })

  it('and no client is imported while the app runs, which would hide a read', () => {
    expect(filesWith(/\bimport\(\s*'[^']*-client'/)).toEqual([])
  })
})
