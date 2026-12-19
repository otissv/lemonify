import type { LutInput } from '@/features/luts/lut-lookup'
import { LutStepOptions } from '@/features/luts/lut-step-options'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { asStepMask } from '@/features/masks/mask'
import type { Mask } from '@/features/masks/mask'
import { LibraryMaskAdder } from '@/features/masks/library-mask-adder'
import { MaskOptions, MaskStepList } from '@/features/masks/mask-options'
import {
  RiArrowDownLine,
  RiArrowUpLine,
  RiDeleteBinLine,
  RiEyeLine,
  RiEyeOffLine,
} from '@remixicon/react'

import { Button } from '@/components/ui/button'
import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { AiToolId } from '@/features/ai/ai-tools'
import type {
  AiContent,
  DenoiseSettings,
  ColouriseSettings,
  DeblurSettings,
  FaceRestoreSettings,
  LowLightSettings,
} from '@/features/ai/ai-tools'
import { DenoiseSettingsForm } from '@/features/denoise/denoise-settings-form'
import { ColouriseSettingsForm } from '@/features/colourise/colourise-settings-form'
import { DeblurSettingsForm } from '@/features/deblur/deblur-settings-form'
import { FaceRestoreSettingsForm } from '@/features/face-restore/face-restore-settings-form'
import { LowLightSettingsForm } from '@/features/low-light/low-light-settings-form'
import { CanvasForm } from '@/features/documents/canvas-form'
import { ClipToggle } from '@/features/pipeline/clip-toggle'
import type { DocumentChange } from '@/features/pipeline/document-change'
import { moveToChange, movePlaces } from '@/features/pipeline/move-places'
import type { MovePlace } from '@/features/pipeline/move-places'
import { isLayerStep } from '@/features/pipeline/layer-kinds'
import {
  canRemoveStep,
  canSwitchOff,
} from '@/features/pipeline/input-layer-rules'
import {
  PipelineStepKind,
  findStep,
  isContainerStep,
} from '@/features/pipeline/pipeline'
import type {
  AiStep,
  Pipeline,
  PipelineStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import type { Canvas } from '@/features/pipeline/canvas'
import type { UpscaleSettings } from '@/features/upscale/upscale-settings'
import { UpscaleSettingsForm } from '@/features/upscale/upscale-settings-form'
import { catalogueOf } from '@/features/workflows/ai-tool-entries'
import type { AiToolEntry } from '@/features/workflows/ai-tool-entries'
import { InputSourcesPanel } from '@/features/workflows/input-sources-panel'
import { OutputPanel } from '@/features/workflows/output-panel'
import type { OutputSettings } from '@/features/workflows/output-settings'
import { SharpOptionsForm } from '@/features/workflows/sharp-options-form'
import { pipelineStepLabel } from '@/features/pipeline/step-problems'
import { NO_PORTRAIT_FOCUS_IN_WORKFLOWS } from '@/features/pipeline/input-layer-rules'
import { MoveToMenu } from '@/features/tools/move-to'
import { StepNameField } from '@/features/tools/step-name-field'
import { StepResetButton } from '@/features/tools/step-reset-button'
import { WorkflowStepMask } from '@/features/workflows/workflow-step-mask'
import { CanvasSizeSelect } from '@/features/workflows/canvas-size-select'
import { CanvasSize } from '@/features/workflows/workflow'
import type { Workflow } from '@/features/workflows/workflow'
import {
  WorkflowContainerOptions,
  WorkflowLayerOptions,
} from '@/features/workflows/workflow-layer-options'
import type { Selection } from '@/features/workflows/workflow-selection'
import { stepLabel } from '@/features/workflows/workflow-steps'

type ChangeHandler = (change: DocumentChange) => void

interface WorkflowOptionsProps {
  workflow: Workflow
  selection: Selection
  aiTools: ReadonlyArray<AiToolEntry>
  /** Applies a change to the workflow's pipeline, as in a document. */
  onChange: ChangeHandler
  onRemove: (id: string) => void
  onMove: (id: string, delta: -1 | 1) => void
  onAddSources: (sourceIds: ReadonlyArray<string>) => void
  onRemoveSource: (sourceId: string) => void
  onOutputChange: (settings: OutputSettings) => void
  onCanvasSizeChange: (canvasSize: CanvasSize) => void
  /** The file name of an image. */
  imageName: (sourceId: string) => string
  /** An image name to show how results are named. */
  sampleName: string
}

interface AiSettingsFormProps {
  step: AiStep
  aiTools: ReadonlyArray<AiToolEntry>
  onChange: (content: AiContent<AiStep>) => void
}

function AiSettingsForm({
  step,
  aiTools,
  onChange,
}: AiSettingsFormProps): React.JSX.Element {
  const catalogue = catalogueOf(aiTools, step.tool)
  if (catalogue === undefined) {
    return (
      <p role="alert" className="p-4 text-body-md text-destructive">
        This tool is not available.
      </p>
    )
  }
  function handleUpscaleChange(settings: UpscaleSettings): void {
    onChange({ tool: AiToolId.Upscale, settings })
  }

  function handleDenoiseChange(settings: DenoiseSettings): void {
    onChange({ tool: AiToolId.Denoise, settings })
  }

  function handleFaceRestoreChange(settings: FaceRestoreSettings): void {
    onChange({ tool: AiToolId.FaceRestore, settings })
  }

  function handleColouriseChange(settings: ColouriseSettings): void {
    onChange({ tool: AiToolId.Colourise, settings })
  }

  function handleDeblurChange(settings: DeblurSettings): void {
    onChange({ tool: AiToolId.Deblur, settings })
  }

  function handleLowLightChange(settings: LowLightSettings): void {
    onChange({ tool: AiToolId.LowLight, settings })
  }

  if (step.tool === AiToolId.Upscale && catalogue.tool === AiToolId.Upscale)
    return (
      <UpscaleSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleUpscaleChange}
      />
    )
  if (step.tool === AiToolId.Denoise && catalogue.tool === AiToolId.Denoise)
    return (
      <DenoiseSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleDenoiseChange}
      />
    )
  if (
    step.tool === AiToolId.FaceRestore &&
    catalogue.tool === AiToolId.FaceRestore
  )
    return (
      <FaceRestoreSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleFaceRestoreChange}
      />
    )
  if (step.tool === AiToolId.Colourise && catalogue.tool === AiToolId.Colourise)
    return (
      <ColouriseSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleColouriseChange}
      />
    )
  if (step.tool === AiToolId.Deblur && catalogue.tool === AiToolId.Deblur)
    return (
      <DeblurSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleDeblurChange}
      />
    )
  if (step.tool === AiToolId.LowLight && catalogue.tool === AiToolId.LowLight)
    return (
      <LowLightSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleLowLightChange}
      />
    )
  return (
    <p role="alert" className="p-4 text-body-md text-destructive">
      This tool is not available.
    </p>
  )
}

interface StepOptionsProps {
  workflowId: string
  step: PipelineStep
  aiTools: ReadonlyArray<AiToolEntry>
  imageName: (sourceId: string) => string
  onChange: ChangeHandler
}

function StepOptions({
  workflowId,
  step,
  aiTools,
  imageName,
  onChange,
}: StepOptionsProps): React.JSX.Element {
  function handleOptions(options: SharpStep['options']): void {
    onChange({ type: 'set-options', stepId: step.id, options })
  }

  function handleSettings(content: AiContent<AiStep>): void {
    onChange({ ...content, type: 'set-settings', stepId: step.id })
  }

  function handleMask(mask: Mask): void {
    onChange({ type: 'set-mask', stepId: step.id, mask: asStepMask(mask) })
  }

  function handleLut(lutId: string | null, input: LutInput): void {
    onChange({ type: 'set-lut', stepId: step.id, lutId, input })
  }

  function handleBlend(blend: StepBlend): void {
    onChange({ type: 'set-blend', stepId: step.id, blend })
  }

  if (isLayerStep(step)) {
    return (
      <WorkflowLayerOptions
        workflowId={workflowId}
        step={step}
        imageName={imageName}
        onChange={onChange}
      />
    )
  }
  if (isContainerStep(step)) {
    return <WorkflowContainerOptions step={step} onChange={onChange} />
  }
  switch (step.kind) {
    case PipelineStepKind.Sharp:
      return (
        <SharpOptionsForm
          op={step.op}
          options={step.options}
          onChange={handleOptions}
        />
      )
    case PipelineStepKind.Ai:
      return (
        <AiSettingsForm
          step={step}
          aiTools={aiTools}
          onChange={handleSettings}
        />
      )
    case PipelineStepKind.MaskLayer:
      return (
        <div className="px-4 pt-4 pb-4">
          <MaskOptions mask={step.mask} onChange={handleMask}>
            <LibraryMaskAdder />
            <MaskStepList
              mask={step.mask}
              onChange={handleMask}
              label={`Mask steps of ${pipelineStepLabel(step)}`}
            />
          </MaskOptions>
        </div>
      )
    case PipelineStepKind.Lut:
      return (
        <LutStepOptions
          step={step}
          onLutChange={handleLut}
          onBlendChange={handleBlend}
        />
      )
    case PipelineStepKind.PortraitFocus:
      return (
        <p className="px-4 pt-4 pb-4 text-caption text-muted-foreground">
          {NO_PORTRAIT_FOCUS_IN_WORKFLOWS}
        </p>
      )
  }
}

interface PanelProps {
  title: string
  children: React.ReactNode
  action?: React.ReactNode
}

function Panel({ title, children, action }: PanelProps): React.JSX.Element {
  return (
    <>
      <div className="flex flex-col gap-1 px-4 pt-4">
        <h2 className="truncate text-title-sm" title={title}>
          {title}
        </h2>
        {action}
      </div>
      {children}
    </>
  )
}

function CanvasPanel({
  canvas,
  canvasSize,
  onChange,
  onCanvasSizeChange,
}: {
  canvas: Canvas
  canvasSize: CanvasSize
  onChange: ChangeHandler
  onCanvasSizeChange: (canvasSize: CanvasSize) => void
}): React.JSX.Element {
  function handleSubmit(next: Canvas): void {
    onChange({ type: 'set-canvas', canvas: next })
  }

  return (
    <Panel title="Canvas">
      <div className="flex flex-col gap-3 p-4">
        <p className="text-body-md text-muted-foreground">
          The picture every input image is drawn on.
        </p>
        <CanvasSizeSelect value={canvasSize} onChange={onCanvasSizeChange} />
        <CanvasForm
          key={`${canvasSize}:${JSON.stringify(canvas)}`}
          initial={canvas}
          submitLabel="Apply canvas"
          sizeShown={canvasSize === CanvasSize.Fixed}
          onSubmit={handleSubmit}
        />
      </div>
    </Panel>
  )
}

function aiCatalogues(entries: ReadonlyArray<AiToolEntry>): AiCatalogues {
  return entries.map(({ tool, catalogue }) => ({ tool: tool.id, catalogue }))
}

function Content(props: WorkflowOptionsProps): React.JSX.Element {
  const {
    workflow,
    selection,
    aiTools,
    imageName,
    onChange,
    onRemove,
    onMove,
  } = props
  switch (selection.kind) {
    case 'none':
      return <NothingSelected />
    case 'canvas':
      return (
        <CanvasPanel
          canvas={workflow.pipeline.canvas}
          canvasSize={workflow.canvasSize}
          onChange={onChange}
          onCanvasSizeChange={props.onCanvasSizeChange}
        />
      )
    case 'inputs':
      return (
        <Panel title="Input images">
          <InputSourcesPanel
            sourceIds={workflow.inputs}
            onAdd={props.onAddSources}
            onRemove={props.onRemoveSource}
          />
        </Panel>
      )
    case 'output':
      return (
        <Panel title="Output">
          <OutputPanel
            settings={workflow.output}
            sampleName={props.sampleName}
            onChange={props.onOutputChange}
          />
        </Panel>
      )
    case 'step': {
      const step = findStep(workflow.pipeline, selection.id)?.step
      if (step === undefined) return <NothingSelected />
      return (
        <Panel
          title={stepLabel(step)}
          action={
            <StepActions
              pipeline={workflow.pipeline}
              step={step}
              onChange={onChange}
              onMove={onMove}
              onRemove={onRemove}
            />
          }
        >
          <StepName step={step} onChange={onChange} />
          <StepOptions
            key={step.id}
            workflowId={workflow.id}
            step={step}
            aiTools={aiTools}
            imageName={imageName}
            onChange={onChange}
          />
          <WorkflowStepMask
            key={`mask-${step.id}`}
            step={step}
            onChange={onChange}
          />
          <StepResetButton
            pipeline={workflow.pipeline}
            step={step}
            catalogues={aiCatalogues(aiTools)}
            onReset={onChange}
          />
        </Panel>
      )
    }
  }
}

interface StepNameProps {
  step: PipelineStep
  onChange: ChangeHandler
}

/** The step's own name, sent as the same change a document's step is renamed by. */
function StepName({ step, onChange }: StepNameProps): React.JSX.Element {
  function handleRename(name: string): void {
    onChange({ type: 'rename-step', stepId: step.id, name })
  }

  return (
    <div className="px-4 pt-3">
      <StepNameField
        key={step.id}
        name={step.name}
        fallback={pipelineStepLabel(step)}
        onRename={handleRename}
      />
    </div>
  )
}

interface StepActionsProps {
  pipeline: Pipeline
  step: PipelineStep
  onChange: ChangeHandler
  onMove: (id: string, delta: -1 | 1) => void
  onRemove: (id: string) => void
}

/** Switch a step on or off, move it earlier or later in its list or to another list with Move to…, or remove it. */
function StepActions({
  pipeline,
  step,
  onChange,
  onMove,
  onRemove,
}: StepActionsProps): React.JSX.Element {
  const label = stepLabel(step)
  const clippable =
    step.clipped === true || (findStep(pipeline, step.id)?.index ?? 0) > 0

  function handleToggle(): void {
    onChange({ type: 'set-enabled', stepId: step.id, enabled: !step.enabled })
  }

  function handleClip(clipped: boolean): void {
    onChange({ type: 'set-clipped', stepId: step.id, clipped })
  }

  function handleEarlier(): void {
    onMove(step.id, -1)
  }

  function handleLater(): void {
    onMove(step.id, 1)
  }

  function handleRemove(): void {
    onRemove(step.id)
  }

  function handleMoveTo(place: MovePlace): void {
    onChange(moveToChange(step.id, place))
  }

  return (
    <div className="-ml-2 flex items-center gap-1">
      {(canSwitchOff(step) || !step.enabled) && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`${step.enabled ? 'Hide' : 'Show'} ${label}`}
          title={step.enabled ? 'Hide this step' : 'Show this step'}
          onClick={handleToggle}
        >
          {step.enabled ? (
            <RiEyeLine aria-hidden="true" />
          ) : (
            <RiEyeOffLine aria-hidden="true" />
          )}
        </Button>
      )}
      {clippable && (
        <ClipToggle
          label={label}
          clipped={step.clipped === true}
          onChange={handleClip}
        />
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${label} earlier`}
        title="Move earlier"
        onClick={handleEarlier}
      >
        <RiArrowUpLine aria-hidden="true" />
      </Button>
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Move ${label} later`}
        title="Move later"
        onClick={handleLater}
      >
        <RiArrowDownLine aria-hidden="true" />
      </Button>
      <MoveToMenu
        label={label}
        places={movePlaces(pipeline, step.id)}
        onChoose={handleMoveTo}
      />
      {canRemoveStep(step) && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label="Remove step"
          title="Remove step"
          onClick={handleRemove}
        >
          <RiDeleteBinLine aria-hidden="true" />
        </Button>
      )}
    </div>
  )
}

function NothingSelected(): React.JSX.Element {
  return (
    <p className="p-4 text-body-md text-muted-foreground">
      Select a step to see its options.
    </p>
  )
}

/** The options of whatever is selected: a step, or the canvas, input images or output of the workflow. */
export function WorkflowOptions(
  props: WorkflowOptionsProps,
): React.JSX.Element {
  return <Content {...props} />
}
