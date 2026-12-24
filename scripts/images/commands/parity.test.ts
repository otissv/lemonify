// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { ActivityService } from '../../../src/server/services/activity-service.ts'
import { AiToolService } from '../../../src/server/services/ai-tool-service.ts'
import { ApiDocumentService } from '../../../src/server/services/api-document-service.ts'
import { AgentAccessService } from '../../../src/server/services/agent-access-service.ts'
import { ApiKeyService } from '../../../src/server/services/api-key-service.ts'
import { WebhookService } from '../../../src/server/services/webhook-service.ts'
import { AuthService } from '../../../src/server/services/auth-service.ts'
import { CreditService } from '../../../src/server/services/credit-service.ts'
import { RealtimeService } from '../../../src/server/services/realtime-service.ts'
import { WorkflowChangeSchema } from '../../../src/features/workflows/workflow-change.ts'
import { DocumentChangeSchema } from '../../../src/features/pipeline/document-change.ts'
import { DocumentBundleService } from '../../../src/server/services/document-bundle-service.ts'
import { ChosenImagesService } from '../../../src/server/services/chosen-images-service.ts'
import { CreateFromService } from '../../../src/server/services/create-from-service.ts'
import { DocumentService } from '../../../src/server/services/document-service.ts'
import { MaskService } from '../../../src/server/services/mask-service.ts'
import { ColourRangeService } from '../../../src/server/services/colour-range-service.ts'
import { TransparencyMaskService } from '../../../src/server/services/transparency-mask-service.ts'
import { OnnxMaskService } from '../../../src/server/services/onnx-mask-service.ts'
import { ClickSelectService } from '../../../src/server/services/click-select-service.ts'
import { LayerPictureService } from '../../../src/server/services/layer-picture-service.ts'
import { ObjectRemovalService } from '../../../src/server/services/object-removal-service.ts'
import { PortraitFocusService } from '../../../src/server/services/portrait-focus-service.ts'
import { BrowserAiSteps } from '../../../src/server/services/browser-ai-steps.ts'
import { OnnxModelService } from '../../../src/server/services/onnx-model-service.ts'
import { PaintBucketService } from '../../../src/server/services/paint-bucket-service.ts'
import { IdempotencyService } from '../../../src/server/services/idempotency-service.ts'
import { KeybindingService } from '../../../src/server/services/keybinding-service.ts'
import { PreviewCopyService } from '../../../src/server/services/preview-copy-service.ts'
import { JobService } from '../../../src/server/services/job-service.ts'
import { RenderService } from '../../../src/server/services/render-service.ts'
import { ResultService } from '../../../src/server/services/result-service.ts'
import { SourceService } from '../../../src/server/services/source-service.ts'
import { LutService } from '../../../src/server/services/lut-service.ts'
import { RecipeService } from '../../../src/server/services/recipe-service.ts'
import { LutExportService } from '../../../src/server/services/lut-export-service.ts'
import { SearchService } from '../../../src/server/services/search-service.ts'
import { CaptionService } from '../../../src/server/services/caption-service.ts'
import { TextReadingService } from '../../../src/server/services/text-reading-service.ts'
import { UserService } from '../../../src/server/services/user-service.ts'
import { WorkflowService } from '../../../src/server/services/workflow-service.ts'
import { COMMANDS } from './index.ts'
import {
  ACTIVITY_COMMANDS,
  WEBHOOK_COMMANDS,
  AGENT_COMMANDS,
  AI_TOOL_COMMANDS,
  API_DOCUMENT_COMMANDS,
  API_KEY_COMMANDS,
  AUTH_COMMANDS,
  CREDIT_COMMANDS,
  REALTIME_COMMANDS,
  BUNDLE_COMMANDS,
  CHOSEN_IMAGES_COMMANDS,
  CREATE_FROM_COMMANDS,
  DOCUMENT_CHANGE_COMMANDS,
  DOCUMENT_COMMANDS,
  PAINT_BUCKET_COMMANDS,
  MASK_COMMANDS,
  COLOUR_RANGE_COMMANDS,
  TRANSPARENCY_MASK_COMMANDS,
  ONNX_MASK_COMMANDS,
  CLICK_SELECT_COMMANDS,
  LAYER_PICTURE_COMMANDS,
  OBJECT_REMOVAL_COMMANDS,
  PORTRAIT_FOCUS_COMMANDS,
  BROWSER_AI_STEP_COMMANDS,
  ONNX_MODEL_COMMANDS,
  JOB_COMMANDS,
  KEYBINDING_COMMANDS,
  IDEMPOTENCY_COMMANDS,
  PREVIEW_COPY_COMMANDS,
  RENDER_COMMANDS,
  RESULT_COMMANDS,
  SEARCH_COMMANDS,
  CAPTION_COMMANDS,
  TEXT_COMMANDS,
  SOURCE_COMMANDS,
  LUT_COMMANDS,
  LUT_EXPORT_COMMANDS,
  RECIPE_COMMANDS,
  USER_COMMANDS,
  WORKFLOW_CHANGE_COMMANDS,
  WORKFLOW_COMMANDS,
} from './parity.ts'
import type { Coverage } from './parity.ts'

type ChangeShape = { shape: { type: { value: string } } }
type ChangeUnion = { options: ReadonlyArray<ChangeShape | ChangeUnion> }

/** Every `type` the change schema accepts, including those in a union nested inside it. */
function typesOf(schema: ChangeShape | ChangeUnion): string[] {
  if ('shape' in schema) return [schema.shape.type.value]
  return schema.options.flatMap(typesOf)
}

const changeTypes = [...new Set(typesOf(DocumentChangeSchema))]
const workflowOnlyTypes = [...new Set(typesOf(WorkflowChangeSchema))].filter(
  (type) => !changeTypes.includes(type),
)

function publicMethods(service: { prototype: object }): string[] {
  return Object.getOwnPropertyNames(service.prototype).filter(
    (name) => name !== 'constructor',
  )
}

const SERVICES: ReadonlyArray<
  [string, { prototype: object }, Readonly<Record<string, Coverage>>]
> = [
  ['DocumentService', DocumentService, DOCUMENT_COMMANDS],
  ['PaintBucketService', PaintBucketService, PAINT_BUCKET_COMMANDS],
  ['MaskService', MaskService, MASK_COMMANDS],
  ['ColourRangeService', ColourRangeService, COLOUR_RANGE_COMMANDS],
  [
    'TransparencyMaskService',
    TransparencyMaskService,
    TRANSPARENCY_MASK_COMMANDS,
  ],
  ['OnnxMaskService', OnnxMaskService, ONNX_MASK_COMMANDS],
  ['ClickSelectService', ClickSelectService, CLICK_SELECT_COMMANDS],
  ['ObjectRemovalService', ObjectRemovalService, OBJECT_REMOVAL_COMMANDS],
  ['LayerPictureService', LayerPictureService, LAYER_PICTURE_COMMANDS],
  ['PortraitFocusService', PortraitFocusService, PORTRAIT_FOCUS_COMMANDS],
  ['BrowserAiSteps', BrowserAiSteps, BROWSER_AI_STEP_COMMANDS],
  ['OnnxModelService', OnnxModelService, ONNX_MODEL_COMMANDS],
  ['SourceService', SourceService, SOURCE_COMMANDS],
  ['LutService', LutService, LUT_COMMANDS],
  ['RecipeService', RecipeService, RECIPE_COMMANDS],
  ['LutExportService', LutExportService, LUT_EXPORT_COMMANDS],
  ['SearchService', SearchService, SEARCH_COMMANDS],
  ['CaptionService', CaptionService, CAPTION_COMMANDS],
  ['TextReadingService', TextReadingService, TEXT_COMMANDS],
  ['ResultService', ResultService, RESULT_COMMANDS],
  ['JobService', JobService, JOB_COMMANDS],
  ['WorkflowService', WorkflowService, WORKFLOW_COMMANDS],
  ['CreateFromService', CreateFromService, CREATE_FROM_COMMANDS],
  ['KeybindingService', KeybindingService, KEYBINDING_COMMANDS],
  ['IdempotencyService', IdempotencyService, IDEMPOTENCY_COMMANDS],
  ['ChosenImagesService', ChosenImagesService, CHOSEN_IMAGES_COMMANDS],
  ['RenderService', RenderService, RENDER_COMMANDS],
  ['PreviewCopyService', PreviewCopyService, PREVIEW_COPY_COMMANDS],
  ['DocumentBundleService', DocumentBundleService, BUNDLE_COMMANDS],
  ['UserService', UserService, USER_COMMANDS],
  ['ActivityService', ActivityService, ACTIVITY_COMMANDS],
  ['AiToolService', AiToolService, AI_TOOL_COMMANDS],
  ['AgentAccessService', AgentAccessService, AGENT_COMMANDS],
  ['ApiKeyService', ApiKeyService, API_KEY_COMMANDS],
  ['WebhookService', WebhookService, WEBHOOK_COMMANDS],
  ['ApiDocumentService', ApiDocumentService, API_DOCUMENT_COMMANDS],
  ['AuthService', AuthService, AUTH_COMMANDS],
  ['CreditService', CreditService, CREDIT_COMMANDS],
  ['RealtimeService', RealtimeService, REALTIME_COMMANDS],
]

const registered = COMMANDS.map(({ name }) => name)

function commandsIn(coverage: Coverage): string[] {
  return Array.isArray(coverage)
    ? (coverage as ReadonlyArray<{ name: string }>).map(({ name }) => name)
    : []
}

describe('the website and the command line have the same features', () => {
  it('has a command for every kind of change the editor can make to a pipeline', () => {
    expect(Object.keys(DOCUMENT_CHANGE_COMMANDS).sort()).toEqual(
      [...changeTypes].sort(),
    )
  })

  it('has a command for every kind of change only a workflow has', () => {
    expect(Object.keys(WORKFLOW_CHANGE_COMMANDS).sort()).toEqual(
      [...workflowOnlyTypes].sort(),
    )
  })

  it('only names commands that are registered', () => {
    const named = [
      ...Object.values(DOCUMENT_CHANGE_COMMANDS).flat(),
      ...Object.values(WORKFLOW_CHANGE_COMMANDS).flat(),
      ...SERVICES.flatMap(([, , table]) =>
        Object.values(table).flatMap(commandsIn),
      ),
    ].map((entry) => (typeof entry === 'string' ? entry : entry.name))
    expect(named.length).toBeGreaterThan(0)
    for (const name of named) expect(registered).toContain(name)
  })

  describe.each(SERVICES)('%s', (_name, service, table) => {
    it('lists every public method, so none is left without a command', () => {
      expect(Object.keys(table).sort()).toEqual(publicMethods(service).sort())
    })

    it('gives a reason for each method that has no command', () => {
      for (const [method, coverage] of Object.entries(table)) {
        if (Array.isArray(coverage)) {
          expect(coverage.length, `${method} has no command`).toBeGreaterThan(0)
          continue
        }
        const reason =
          'screenOnly' in coverage
            ? coverage.screenOnly
            : (coverage as { internal: string }).internal
        expect(reason.length, `${method} needs a reason`).toBeGreaterThan(0)
      }
    })
  })
})
