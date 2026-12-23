import { z } from 'zod'

import { AiWorkSchema } from '@/features/ai/ai-tools'
import {
  AiStepResultSaveSchema,
  aiStepPictureSchema,
  keptResultSchema,
} from '@/features/ai/browser-ai-step'
import {
  ClickSelectMatteSchema,
  ClickSelectRequestSchema,
  ClickSelectTargetSchema,
} from '@/features/ai/click-select'
import {
  ObjectRemovalFillSchema,
  ObjectRemovalRequestSchema,
} from '@/features/ai/object-removal'
import {
  OnnxMaskMatteSchema,
  OnnxMaskRequestSchema,
} from '@/features/ai/onnx-mask'
import { describedInput, describedOutput } from '@/features/api/described'
import { endpoint } from '@/features/api/endpoint'
import { fileAnswerSchema } from '@/features/api/file-body'
import { documentViewSchema } from '@/features/documents/document'
import { jobViewSchema } from '@/features/jobs/job-view'
import {
  PortraitDepthRequestSchema,
  PortraitDepthSaveSchema,
  PortraitFocusAtSchema,
  pictureBeforeSchema,
} from '@/features/portrait-focus/portrait-focus-requests'

const TOOLS = { inputStructure: 'detailed', tags: ['AI tools'] } as const
/** What the server's GPU works out in the background. */
const QUEUED = {
  ...TOOLS,
  method: 'POST',
  successStatus: 202,
  kind: 'ai',
} as const
const LAYER = '/documents/{id}/layers/{layerId}'
const STEP = '/documents/{id}/steps/{stepId}'
const AI_STEP = '/documents/{id}/ai-steps/{stepId}'
const QUEUED_CODES = ['invalid_input', 'not_found', 'limit_reached'] as const
/** What an endpoint that adds what a browser worked out can answer with. */
const ADDED_CODES = [...QUEUED_CODES, 'out_of_date'] as const
const ADDED =
  'For an app that runs the model itself. Send what it made as a PNG in base64; it is added as the server’s own would be, as one step to undo. out_of_date means that the document kept changing meanwhile: send it again.'
const layerParams = z.object({ id: z.string(), layerId: z.string() })
const stepParams = z.object({ id: z.string(), stepId: z.string() })
const job = describedOutput(jobViewSchema)
const document = describedOutput(documentViewSchema)
/** The address names the document and the step. */
const NAMED_STEP = { documentId: true, stepId: true } as const
const NAMED_LAYER = { documentId: true, layerId: true } as const

/** The AI tools that work on a layer's pixels and change its mask or add a layer. */
export const aiLayerToolsContract = {
  clickSelect: endpoint(
    {
      ...QUEUED,
      path: `${STEP}/click-selections`,
      summary: 'Adds what clicks on a pixel layer select to a step’s mask',
      description: 'The answer is a job, which changes the document.',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(ClickSelectRequestSchema.omit(NAMED_STEP)),
      }),
    )
    .output(job),
  previewClickSelect: endpoint(
    {
      ...QUEUED,
      path: `${STEP}/click-selections/previews`,
      isRead: true,
      summary: 'Works out what clicks select, without changing the document',
      description:
        'The answer is a job. When it is done, its result names the greys, which are read at /documents/{id}/renders/mask-preview/{key}.',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(ClickSelectTargetSchema.omit(NAMED_STEP)),
      }),
    )
    .output(job),
  addClickSelect: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${STEP}/click-selections/made`,
      summary: 'Adds what your own model selected to a step’s mask',
      description: ADDED,
    },
    ADDED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(ClickSelectMatteSchema.omit(NAMED_STEP)),
      }),
    )
    .output(document),
  makeMask: endpoint(
    {
      ...QUEUED,
      path: `${STEP}/ai-masks`,
      summary:
        'Adds a background, depth, sky, person or face mask to a step’s mask',
      description: 'The answer is a job, which changes the document.',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(OnnxMaskRequestSchema.omit(NAMED_STEP)),
      }),
    )
    .output(job),
  addMask: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${STEP}/ai-masks/made`,
      summary: 'Adds a mask your own model made to a step’s mask',
      description: ADDED,
    },
    ADDED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(OnnxMaskMatteSchema.omit(NAMED_STEP)),
      }),
    )
    .output(document),
  removeObject: endpoint(
    {
      ...QUEUED,
      path: `${LAYER}/object-removals`,
      summary: 'Fills an area of a pixel layer, on a new layer above it',
      description: 'The answer is a job, which changes the document.',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: layerParams,
        body: describedInput(ObjectRemovalRequestSchema.omit(NAMED_LAYER)),
      }),
    )
    .output(job),
  addFill: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${LAYER}/object-removals/made`,
      summary: 'Adds an area your own model filled, on a new layer',
      description: ADDED,
    },
    ADDED_CODES,
  )
    .input(
      z.object({
        params: layerParams,
        body: describedInput(ObjectRemovalFillSchema.omit(NAMED_LAYER)),
      }),
    )
    .output(document),
}

/** Portrait focus: the depth its blur follows, and where the focus is. */
export const portraitFocusContract = {
  workOutDepth: endpoint(
    {
      ...QUEUED,
      path: `${STEP}/depths`,
      summary: 'Works out the depth of a Portrait focus step',
      description: 'The answer is a job, which changes the document.',
    },
    QUEUED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(
          PortraitDepthRequestSchema.omit(NAMED_STEP).optional(),
        ),
      }),
    )
    .output(job),
  addDepth: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${STEP}/depths/made`,
      summary: 'Keeps a depth your own model worked out',
      description: ADDED,
    },
    ADDED_CODES,
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(PortraitDepthSaveSchema.omit(NAMED_STEP)),
      }),
    )
    .output(document),
  pictureBefore: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: `${STEP}/picture-before`,
      summary: 'The picture a Portrait focus step blurs',
    },
    ['invalid_input', 'not_found'],
  )
    .input(z.object({ params: stepParams }))
    .output(describedOutput(pictureBeforeSchema)),
  focusAt: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${STEP}/focus-points`,
      summary: 'Focuses on what is at a point of the canvas',
    },
    ['invalid_input', 'not_found', 'out_of_date', 'limit_reached'],
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(PortraitFocusAtSchema.omit(NAMED_STEP)),
      }),
    )
    .output(document),
  depth: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: '/portrait-depths/{digest}',
      summary: 'A depth kept with one of your documents, as a grey PNG',
      kind: 'picture',
    },
    ['not_found'],
  )
    .input(z.object({ params: z.object({ digest: z.string() }) }))
    .output(fileAnswerSchema),
}

/** Running the AI steps of a document, on the server or by an app itself. */
export const aiStepsContract = {
  run: endpoint(
    {
      ...QUEUED,
      path: `${AI_STEP}/runs`,
      summary: 'Runs an AI step on the server',
      description:
        'The answer is a job. The AI steps before it must have run; conflict means that it has run already.',
    },
    [...QUEUED_CODES, 'conflict'],
  )
    .input(z.object({ params: stepParams }))
    .output(job),
  work: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: AI_STEP,
      summary: 'What an AI step that waits to run would run',
      description: 'conflict means that it has run already.',
    },
    ['invalid_input', 'not_found', 'conflict'],
  )
    .input(z.object({ params: stepParams }))
    .output(describedOutput(AiWorkSchema)),
  picture: endpoint(
    {
      ...TOOLS,
      method: 'GET',
      path: `${AI_STEP}/picture`,
      summary: 'The picture an AI step works on',
      description: 'For an app that runs the model itself.',
    },
    ['invalid_input', 'not_found', 'conflict'],
  )
    .input(z.object({ params: stepParams }))
    .output(describedOutput(aiStepPictureSchema)),
  save: endpoint(
    {
      ...TOOLS,
      method: 'POST',
      path: `${AI_STEP}/results`,
      summary: 'Keeps what your own model made as an AI step’s result',
      description:
        'conflict means that the step has run already, or that the picture before it changed since it was read.',
      successStatus: 201,
    },
    [...QUEUED_CODES, 'conflict'],
  )
    .input(
      z.object({
        params: stepParams,
        body: describedInput(AiStepResultSaveSchema.omit(NAMED_STEP)),
      }),
    )
    .output(keptResultSchema),
}
