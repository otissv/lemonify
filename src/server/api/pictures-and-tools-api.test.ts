// @vitest-environment node
import { Readable } from 'node:stream'

import type { AnyContractProcedure } from '@orpc/contract'
import { afterAll, describe, expect, it, vi } from 'vitest'

import { AiToolId, WorkerPool } from '@/features/ai/ai-tools'
import { apiContract } from '@/features/api/contract'
import {
  CHANGE_CODES,
  FULL_ACCESS_CODES,
  REPEAT_CODES,
  SHARED_CODES,
  SIGNED_IN_CODES,
} from '@/features/api/endpoint'
import { ERROR_CODES, isErrorCode } from '@/features/api/error-codes'
import type { ErrorCode } from '@/features/api/error-codes'
import { HIDE_ALL, asStepMask } from '@/features/masks/mask'
import { TILE_SIZE } from '@/lib/images/tile-pyramid'
import { documentView } from '@/test/document-fixtures'

import { AppError, ErrorKind } from '../errors.ts'
import { JobKind, JobState } from '../jobs/job-types.ts'
import { ApiHarness } from '../testing/api-harness.ts'
import type { ApiStandIns } from '../testing/api-harness.ts'

/**
 * What the services do has tests of its own; these say that each endpoint
 * passes on what it was sent, answers as it is described, and gives every
 * refusal it lists.
 */

const answered = new Set<string>()
const ANN = { userId: 'ann', name: 'Ann' }
const KEY = 'a'.repeat(64)
const PNG = Buffer.from('a png')
const SIGNAL = expect.any(AbortSignal)
const COMMON: ReadonlySet<string> = new Set([
  ...SHARED_CODES,
  ...SIGNED_IN_CODES,
  ...CHANGE_CODES,
  ...FULL_ACCESS_CODES,
  ...REPEAT_CODES,
])

const JOB = {
  id: 'j1',
  kind: JobKind.Preview,
  state: JobState.Waiting,
  pool: WorkerPool.Cpu,
  progress: 0,
  ranOnCpu: false,
  result: null,
  error: null,
  documentId: 'd1',
  workflowRunId: null,
  createdAt: '2026-01-01T00:00:00.000Z',
  startedAt: null,
  finishedAt: null,
}
const DOCUMENT = documentView([], 'd1')
const SIZE = { width: 40, height: 30, tileSize: TILE_SIZE } as const
const TILE = { data: PNG, mediaType: 'image/webp' }
const DRAWN = {
  box: { left: 0, top: 0, right: 4, bottom: 4 },
  scale: 1,
  width: 4,
  height: 4,
  png: PNG.toString('base64'),
}
const AREA = { top: 0, rows: [[0, 4]] }
const PART = {
  op: 'shape',
  mode: 'add',
  strength: 100,
  shape: { kind: 'area', area: AREA },
}
const STROKE = {
  id: '6f1c6c4e-0f43-4a8f-9a57-2d2f0f8f2b12',
  tool: 'bucket',
  colour: '#ff0000',
  opacity: 100,
  at: [1, 1],
  tolerance: 32,
  contiguous: true,
  area: AREA,
  clip: [
    [0, 0],
    [4, 0],
    [4, 4],
    [0, 4],
  ],
}

type StandIn = Exclude<
  keyof ApiStandIns,
  `${string}Limit` | 'aiTools' | 'bundles' | 'lutExports' | 'onnxModels'
>

type Case = {
  endpoint: AnyContractProcedure
  /** The service's method behind it, and what that gives. */
  calls: [StandIn, string]
  gives: unknown
  /** What the method is passed after who asks. */
  given: unknown[]
  params?: Record<string, string>
  body?: unknown
  /** The JSON it answers with, when that is not what the method gave. */
  answers?: unknown
  /** What it answers with, when it is a file. */
  file?: { type: string; content: string }
}

const BODY = { anything: 'as it was sent' }
const ON_DOCUMENT = { params: { id: 'd1' }, body: BODY, given: ['d1', BODY] }
const ON_WORKFLOW = { params: { id: 'w1' }, body: BODY, given: ['w1', BODY] }
const STEP = { id: 'd1', stepId: 's1' }
const LAYER = { id: 'd1', layerId: 'l1' }
const TO_STEP = {
  params: STEP,
  body: BODY,
  given: [{ ...BODY, documentId: 'd1', stepId: 's1' }],
}
const TO_LAYER = {
  params: LAYER,
  body: BODY,
  given: [{ ...BODY, documentId: 'd1', layerId: 'l1' }],
}
const TILE_FILE = { type: 'image/webp', content: 'a png' }
const {
  aiLayerTools,
  aiSteps,
  layerTools,
  portraitFocus,
  previewCopies,
  renders,
  workflowRenders,
} = apiContract

const CASES: Case[] = [
  {
    endpoint: renders.preview,
    calls: ['renders', 'requestPreview'],
    gives: JOB,
    ...ON_DOCUMENT,
  },
  {
    endpoint: renders.pictureTiles,
    calls: ['renders', 'requestPictureTiles'],
    gives: JOB,
    ...ON_DOCUMENT,
  },
  {
    endpoint: renders.thumbnails,
    calls: ['renders', 'requestThumbnails'],
    gives: JOB,
    ...ON_DOCUMENT,
  },
  {
    endpoint: renders.export,
    calls: ['renders', 'requestExport'],
    gives: JOB,
    ...ON_DOCUMENT,
  },
  {
    endpoint: renders.clearUnused,
    calls: ['renders', 'clearUnusedResults'],
    gives: { removed: 2 },
    params: { id: 'd1' },
    given: ['d1'],
  },
  {
    endpoint: renders.render,
    calls: ['renders', 'fetch'],
    gives: { stream: Readable.from([PNG]), mediaType: 'image/webp' },
    params: { id: 'd1', kind: 'preview', key: KEY },
    given: ['d1', 'preview', KEY],
    file: TILE_FILE,
  },
  {
    endpoint: renders.picture,
    calls: ['renders', 'pictureInfo'],
    gives: SIZE,
    params: { id: 'd1', key: KEY },
    given: ['d1', KEY],
  },
  {
    endpoint: renders.tile,
    calls: ['renders', 'pictureTile'],
    gives: TILE,
    params: { id: 'd1', key: KEY, tile: '0_0_0' },
    given: ['d1', KEY, '0_0_0'],
    file: TILE_FILE,
  },
  {
    endpoint: workflowRenders.preview,
    calls: ['renders', 'requestWorkflowPreview'],
    gives: JOB,
    ...ON_WORKFLOW,
  },
  {
    endpoint: workflowRenders.pictureTiles,
    calls: ['renders', 'requestWorkflowPictureTiles'],
    gives: JOB,
    ...ON_WORKFLOW,
  },
  {
    endpoint: workflowRenders.thumbnails,
    calls: ['renders', 'requestWorkflowThumbnails'],
    gives: JOB,
    ...ON_WORKFLOW,
  },
  {
    endpoint: workflowRenders.render,
    calls: ['renders', 'fetchWorkflow'],
    gives: { stream: Readable.from([PNG]), mediaType: 'image/webp' },
    params: { id: 'w1', kind: 'workflow-node', key: KEY },
    given: ['w1', 'workflow-node', KEY],
    file: TILE_FILE,
  },
  {
    endpoint: workflowRenders.picture,
    calls: ['renders', 'workflowPictureInfo'],
    gives: SIZE,
    params: { id: 'w1', key: KEY },
    given: ['w1', KEY],
  },
  {
    endpoint: workflowRenders.tile,
    calls: ['renders', 'workflowPictureTile'],
    gives: TILE,
    params: { id: 'w1', key: KEY, tile: '1_0_0' },
    given: ['w1', KEY, '1_0_0'],
    file: TILE_FILE,
  },
  {
    endpoint: previewCopies.image,
    calls: ['previewCopies', 'sourceInfo'],
    gives: SIZE,
    params: { id: 'i1' },
    given: ['i1', SIGNAL],
  },
  {
    endpoint: previewCopies.imageTile,
    calls: ['previewCopies', 'sourceTile'],
    gives: TILE,
    params: { id: 'i1', tile: '0_0_0' },
    given: ['i1', '0_0_0', SIGNAL],
    file: TILE_FILE,
  },
  {
    endpoint: previewCopies.result,
    calls: ['previewCopies', 'resultInfo'],
    gives: SIZE,
    params: { key: KEY },
    given: [KEY, SIGNAL],
  },
  {
    endpoint: previewCopies.resultTile,
    calls: ['previewCopies', 'resultTile'],
    gives: TILE,
    params: { key: KEY, tile: '0_0_0' },
    given: [KEY, '0_0_0', SIGNAL],
    file: TILE_FILE,
  },
  {
    endpoint: layerTools.bucketStroke,
    calls: ['paintBucket', 'stroke'],
    gives: STROKE,
    params: LAYER,
    body: BODY,
    given: ['d1', 'l1', BODY],
  },
  {
    endpoint: layerTools.wandArea,
    calls: ['paintBucket', 'selectArea'],
    gives: AREA,
    params: LAYER,
    body: BODY,
    given: ['d1', 'l1', BODY],
  },
  {
    endpoint: layerTools.colourRangeSelection,
    calls: ['colourRange', 'selectionShape'],
    gives: { kind: 'area', area: AREA },
    params: LAYER,
    body: BODY,
    given: ['d1', 'l1', BODY],
  },
  {
    endpoint: layerTools.colourRangePart,
    calls: ['colourRange', 'maskPart'],
    gives: PART,
    params: STEP,
    body: BODY,
    given: ['d1', 's1', BODY],
  },
  {
    endpoint: layerTools.transparencyMask,
    calls: ['transparencyMasks', 'mask'],
    gives: asStepMask(HIDE_ALL),
    params: LAYER,
    given: ['d1', 'l1'],
  },
  {
    endpoint: layerTools.maskAsSelection,
    calls: ['masks', 'loadedMaskShape'],
    gives: { kind: 'area', area: AREA },
    params: { ...STEP, layerId: 'l1' },
    given: ['d1', 's1', 'l1'],
  },
  {
    endpoint: layerTools.maskForStep,
    calls: ['masks', 'transferredMask'],
    gives: asStepMask(HIDE_ALL),
    params: { ...STEP, toId: 's2' },
    given: ['d1', 's1', 's2'],
  },
  {
    endpoint: layerTools.maskView,
    calls: ['masks', 'maskView'],
    gives: DRAWN,
    params: STEP,
    body: BODY,
    given: ['d1', 's1', BODY],
  },
  {
    endpoint: layerTools.selectionOutline,
    calls: ['masks', 'selectionOutline'],
    gives: DRAWN,
    body: BODY,
    given: [BODY],
  },
  {
    endpoint: layerTools.layerPicture,
    calls: ['layerPictures', 'picture'],
    gives: { picture: PNG, left: 2, top: 3 },
    params: LAYER,
    given: ['d1', 'l1'],
    answers: { picture: PNG.toString('base64'), left: 2, top: 3 },
  },
  {
    endpoint: aiLayerTools.clickSelect,
    calls: ['clickSelect', 'queue'],
    gives: JOB,
    ...TO_STEP,
  },
  {
    endpoint: aiLayerTools.previewClickSelect,
    calls: ['clickSelect', 'queuePreview'],
    gives: JOB,
    ...TO_STEP,
  },
  {
    endpoint: aiLayerTools.addClickSelect,
    calls: ['clickSelect', 'addMatte'],
    gives: DOCUMENT,
    ...TO_STEP,
  },
  {
    endpoint: aiLayerTools.makeMask,
    calls: ['onnxMasks', 'queue'],
    gives: JOB,
    ...TO_STEP,
  },
  {
    endpoint: aiLayerTools.addMask,
    calls: ['onnxMasks', 'addMatte'],
    gives: DOCUMENT,
    ...TO_STEP,
  },
  {
    endpoint: aiLayerTools.removeObject,
    calls: ['objectRemoval', 'queue'],
    gives: JOB,
    ...TO_LAYER,
  },
  {
    endpoint: aiLayerTools.addFill,
    calls: ['objectRemoval', 'addFill'],
    gives: DOCUMENT,
    ...TO_LAYER,
  },
  {
    endpoint: portraitFocus.workOutDepth,
    calls: ['portraitFocus', 'queueDepth'],
    gives: JOB,
    params: STEP,
    given: [{ documentId: 'd1', stepId: 's1' }],
  },
  {
    endpoint: portraitFocus.addDepth,
    calls: ['portraitFocus', 'saveDepth'],
    gives: DOCUMENT,
    ...TO_STEP,
  },
  {
    endpoint: portraitFocus.pictureBefore,
    calls: ['portraitFocus', 'pictureBefore'],
    gives: { png: PNG, from: KEY },
    params: STEP,
    given: ['d1', 's1'],
    answers: { picture: PNG.toString('base64'), from: KEY },
  },
  {
    endpoint: portraitFocus.focusAt,
    calls: ['portraitFocus', 'focusAt'],
    gives: DOCUMENT,
    ...TO_STEP,
  },
  {
    endpoint: portraitFocus.depth,
    calls: ['portraitFocus', 'depthPicture'],
    gives: PNG,
    params: { digest: KEY },
    given: [KEY],
    file: { type: 'image/png', content: 'a png' },
  },
  {
    endpoint: aiSteps.run,
    calls: ['renders', 'requestAiStep'],
    gives: JOB,
    params: STEP,
    given: ['d1', 's1'],
  },
  {
    endpoint: aiSteps.work,
    calls: ['browserAiSteps', 'step'],
    gives: { tool: AiToolId.Saliency, settings: { model: 'u2net' } },
    params: STEP,
    given: ['d1', 's1'],
  },
  {
    endpoint: aiSteps.picture,
    calls: ['browserAiSteps', 'picture'],
    gives: { png: PNG, key: KEY },
    params: STEP,
    given: ['d1', 's1'],
    answers: { picture: PNG.toString('base64'), key: KEY },
  },
  {
    endpoint: aiSteps.save,
    calls: ['browserAiSteps', 'save'],
    gives: { resultId: 'r1' },
    ...TO_STEP,
  },
]

const KIND_OF_STATUS: Readonly<Record<number, ErrorKind>> = {
  404: ErrorKind.NotFound,
  409: ErrorKind.Conflict,
  422: ErrorKind.Validation,
  429: ErrorKind.Limit,
}

function refusalOf(code: ErrorCode): AppError {
  const kind = KIND_OF_STATUS[ERROR_CODES[code].status]
  if (kind === undefined) throw new Error(`No kind of error gives ${code}.`)
  return new AppError(kind, 'Refused.', { code })
}

/** The codes an endpoint lists of its own, beside those every one has. */
function ownCodes(endpoint: AnyContractProcedure): ErrorCode[] {
  return Object.keys(endpoint['~orpc'].errorMap)
    .filter(isErrorCode)
    .filter((code) => !COMMON.has(code))
}

function routeOf(endpoint: AnyContractProcedure): {
  method: string
  path: string
} {
  const { method = '', path = '' } = endpoint['~orpc'].route
  return { method, path }
}

function addressOf({ endpoint, params = {} }: Case): string {
  return routeOf(endpoint).path.replace(
    /\{(\w+)\}/g,
    (_, name: string) => params[name] ?? '',
  )
}

async function harnessWith(
  { calls: [service, method] }: Case,
  stand: () => Promise<unknown>,
): Promise<ApiHarness> {
  return ApiHarness.start(answered, { [service]: { [method]: stand } })
}

const NAMED = CASES.map((each): [string, Case] => {
  const { method, path } = routeOf(each.endpoint)
  return [`${method} ${path}`, each]
})

let last: ApiHarness

afterAll(() => {
  expect(
    last.api.untried(
      apiContract.aiLayerTools,
      apiContract.aiSteps,
      apiContract.layerTools,
      apiContract.portraitFocus,
      apiContract.previewCopies,
      apiContract.renders,
      apiContract.workflowRenders,
    ),
  ).toEqual([])
})

describe.each(NAMED)('%s', (_name, each) => {
  const { method } = routeOf(each.endpoint)

  it('passes on what it was sent, and answers as described', async () => {
    const stand = vi.fn().mockResolvedValue(each.gives)
    last = await harnessWith(each, stand)
    const response = await last.send(method, addressOf(each), each.body)
    expect(response.ok).toBe(true)
    expect(stand).toHaveBeenCalledExactlyOnceWith(ANN, ...each.given)
    if (each.file === undefined) {
      expect(await response.json()).toEqual(
        JSON.parse(JSON.stringify(each.answers ?? each.gives)),
      )
      return
    }
    expect(response.headers.get('Content-Type')).toBe(each.file.type)
    expect(response.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(await response.text()).toBe(each.file.content)
  })

  it.each(ownCodes(each.endpoint))('gives the refusal %s', async (code) => {
    last = await harnessWith(each, vi.fn().mockRejectedValue(refusalOf(code)))
    const response = await last.send(method, addressOf(each), each.body)
    expect(response.status).toBe(ERROR_CODES[code].status)
    expect(await response.json()).toMatchObject({ code })
  })
})

describe('a picture read by its key', () => {
  const pictures = CASES.filter(({ endpoint }) => {
    const { meta } = endpoint['~orpc']
    return 'kind' in meta && meta.kind === 'picture'
  })

  it('counts against the limit of pictures only, and is kept by the browser', async () => {
    expect(pictures.length).toBeGreaterThan(0)
    for (const each of pictures) {
      const gives = each.file === undefined ? each.gives : fresh(each)
      last = await harnessWith(each, async () => gives)
      const response = await last.send('GET', addressOf(each))
      const { path } = routeOf(each.endpoint)
      expect(response.headers.get('RateLimit'), path).toContain('"picture"')
      expect(response.headers.get('RateLimit'), path).not.toContain('"work"')
      expect(response.headers.get('Cache-Control'), path).toMatch(
        /^private,.*immutable/,
      )
    }
  })

  it('is not kept when there is none', async () => {
    for (const each of pictures) {
      last = await harnessWith(each, async () => {
        throw refusalOf('not_found')
      })
      const response = await last.send('GET', addressOf(each))
      expect(response.headers.get('Cache-Control') ?? '').not.toContain(
        'immutable',
      )
    }
  })
})

/** What the method gave, with a stream nobody has read yet. */
function fresh({ gives }: Case): unknown {
  return typeof gives === 'object' && gives !== null && 'stream' in gives
    ? { ...gives, stream: Readable.from([PNG]) }
    : gives
}

it('a browser that goes away stops the wait for a preview copy', async () => {
  let given: AbortSignal | undefined
  last = await ApiHarness.start(answered, {
    previewCopies: {
      sourceInfo: async (_actor, _id, signal) => {
        given = signal
        return SIZE
      },
    },
  })
  const gone = new AbortController()
  await last.handle(
    new Request('http://localhost/api/v1/preview-copies/images/i1', {
      signal: gone.signal,
    }),
  )
  expect(given?.aborted).toBe(false)
  gone.abort()
  expect(given?.aborted).toBe(true)
})
