import type { LutInput } from '@/features/luts/lut-lookup'
import { LutStepOptions } from '@/features/luts/lut-step-options'
import type { LutStep } from '@/features/luts/lut-step'
import { useCallback, useId } from 'react'

import { OverlayHint } from '@/features/overlay/overlay-hint'
import { AiRunControl } from '@/features/ai/ai-run-control'
import { isSubjectResize } from '@/features/smart-crop/subject-resize'
import { catalogueFor } from '@/features/ai/ai-defaults'
import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { AiToolId } from '@/features/ai/ai-tools'
import type {
  AiCatalogue,
  DenoiseCatalogue,
  DenoiseSettings,
  ColouriseCatalogue,
  ColouriseSettings,
  DeblurCatalogue,
  DeblurSettings,
  FaceRestoreCatalogue,
  FaceRestoreSettings,
  LowLightCatalogue,
  LowLightSettings,
} from '@/features/ai/ai-tools'
import { DenoiseSettingsForm } from '@/features/denoise/denoise-settings-form'
import { ColouriseSettingsForm } from '@/features/colourise/colourise-settings-form'
import { DeblurSettingsForm } from '@/features/deblur/deblur-settings-form'
import { FaceRestoreSettingsForm } from '@/features/face-restore/face-restore-settings-form'
import { LowLightSettingsForm } from '@/features/low-light/low-light-settings-form'
import { isLayerStep } from '@/features/pipeline/layer-kinds'
import {
  PipelineStepKind,
  findStep,
  isContainerStep,
} from '@/features/pipeline/pipeline'
import type { DocumentChange } from '@/features/pipeline/document-change'
import type {
  AiStep,
  ContainerStep,
  EmbeddedDocumentStep,
  MaskLayerStep,
  Pipeline,
  PipelineStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import type { Mask, StepMask } from '@/features/masks/mask'
import { DocumentMaskAdder } from '@/features/masks/document-mask-adder'
import { MaskOptions } from '@/features/masks/mask-options'
import { StepMaskOptions } from '@/features/masks/step-mask-options'
import { LoadMaskControl } from '@/features/masks/load-mask-control'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import {
  colourSources,
  maskDestinations,
  selectionTargets,
} from '@/features/masks/selection-targets'
import { MaskTransferControl } from '@/features/masks/mask-transfer-control'
import type { MaskDestination } from '@/features/masks/mask-transfer-menu'
import { isPlacedStep } from '@/features/pipeline/placed-step'
import { layerSettingsOf } from '@/features/pipeline/layer'
import type { LayerSettings } from '@/features/pipeline/layer'
import {
  applyStepChange,
  setAiSettings,
  renameStep,
  setLayerSettings,
  setSharpOptions,
  setStepBlend,
  setLut,
  setEmbedded,
  setStepMask,
  setOwnMask,
  ungroupSteps,
} from '@/features/pipeline/pipeline-actions'
import {
  DEFAULT_STEP_BLEND,
  supportsBlend,
} from '@/features/pipeline/step-blend'
import type { StepBlend } from '@/features/pipeline/step-blend'
import { StepResetButton } from '@/features/tools/step-reset-button'
import { StepBlendForm } from '@/features/tools/step-blend-form'
import { StepNameField } from '@/features/tools/step-name-field'
import { LayerSettingsForm } from '@/features/tools/layer-settings-form'
import { LayerStepOptions } from '@/features/tools/layer-step-options'
import {
  pipelineStepLabel,
  pipelineStepTitle,
} from '@/features/pipeline/step-problems'
import { usePreview } from '@/features/pipeline/use-preview'
import { useStepDraft } from '@/features/pipeline/use-step-draft'
import { usePictureSizeBefore } from '@/features/pipeline/use-step-thumbnails'
import { UpscaleSettingsForm } from '@/features/upscale/upscale-settings-form'
import { PortraitFocusOptions } from '@/features/portrait-focus/portrait-focus-options'
import type { UpscaleSettings } from '@/features/upscale/upscale-settings'
import { SharpOptionsForm } from '@/features/workflows/sharp-options-form'
import { Button } from '@/components/ui/button'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { useUiStore } from '@/store/ui-store'

interface MaskLayerStepOptionsProps {
  documentId: string
  step: MaskLayerStep
  targets: ReadonlyArray<SelectionTarget>
  destinations: ReadonlyArray<MaskDestination>
  /** The pixel layers whose colours Color Range can read. */
  sources: ReadonlyArray<SelectionTarget>
}

function MaskLayerStepOptions({
  documentId,
  step,
  targets,
  destinations,
  sources,
}: MaskLayerStepOptionsProps): React.JSX.Element {
  const stepId = step.id
  const handleChange = useCallback(
    (mask: Mask): void => {
      setStepMask(documentId, stepId, mask)
    },
    [documentId, stepId],
  )
  return (
    <div className="px-4 pt-4 pb-4">
      <MaskOptions
        mask={step.mask}
        onChange={handleChange}
        actions={
          <>
            <LoadMaskControl
              documentId={documentId}
              stepId={stepId}
              targets={targets}
            />
            <MaskTransferControl
              documentId={documentId}
              stepId={stepId}
              steps={destinations}
            />
          </>
        }
      >
        <DocumentMaskAdder
          documentId={documentId}
          stepId={stepId}
          sources={sources}
        />
      </MaskOptions>
    </div>
  )
}

interface StepOptionsProps {
  documentId: string
  catalogues: AiCatalogues
}

interface OwnMaskOptionsProps {
  documentId: string
  step: PipelineStep
  targets: ReadonlyArray<SelectionTarget>
  destinations: ReadonlyArray<MaskDestination>
  /** The pixel layers whose colours Color Range can read. */
  sources: ReadonlyArray<SelectionTarget>
}

/** The selected step's own mask (masks decisions 3, 5 and 7). */
function OwnMaskOptions({
  documentId,
  step,
  targets,
  destinations,
  sources,
}: OwnMaskOptionsProps): React.JSX.Element | null {
  const stepId = step.id
  const handleChange = useCallback(
    (mask: StepMask | null): void => {
      setOwnMask(documentId, stepId, mask)
    },
    [documentId, stepId],
  )
  if (step.kind === PipelineStepKind.MaskLayer) return null
  const { mask } = step
  return (
    <StepMaskOptions
      mask={mask}
      pinnable={isPlacedStep(step)}
      onChange={handleChange}
      adding={
        <p className="text-body-md text-muted-foreground">
          No mask. Add one from the mask button's menu in the sidebar.
        </p>
      }
      actions={
        <>
          <LoadMaskControl
            documentId={documentId}
            stepId={stepId}
            targets={targets}
          />
          <MaskTransferControl
            documentId={documentId}
            stepId={stepId}
            steps={destinations}
          />
        </>
      }
    >
      <DocumentMaskAdder
        documentId={documentId}
        stepId={stepId}
        sources={sources}
      />
    </StepMaskOptions>
  )
}

interface SharpStepOptionsProps {
  documentId: string
  step: SharpStep
}

interface UpscaleStepOptionsProps {
  documentId: string
  step: Extract<AiStep, { tool: AiToolId.Upscale }>
  catalogue: Extract<AiCatalogue, { tool: AiToolId.Upscale }>
}

interface DenoiseStepOptionsProps {
  documentId: string
  step: Extract<AiStep, { tool: AiToolId.Denoise }>
  catalogue: DenoiseCatalogue
}

interface FaceRestoreStepOptionsProps {
  documentId: string
  step: Extract<AiStep, { tool: AiToolId.FaceRestore }>
  catalogue: FaceRestoreCatalogue
}

interface ColouriseStepOptionsProps {
  documentId: string
  step: Extract<AiStep, { tool: AiToolId.Colourise }>
  catalogue: ColouriseCatalogue
}

interface DeblurStepOptionsProps {
  documentId: string
  step: Extract<AiStep, { tool: AiToolId.Deblur }>
  catalogue: DeblurCatalogue
}

interface LowLightStepOptionsProps {
  documentId: string
  step: Extract<AiStep, { tool: AiToolId.LowLight }>
  catalogue: LowLightCatalogue
}

type SharpOptions = SharpStep['options']

function SharpStepOptions({
  documentId,
  step,
}: SharpStepOptionsProps): React.JSX.Element {
  const stepId = step.id
  const { draft, change, flush } = useStepDraft<SharpOptions>(
    step.options,
    (options) => {
      setSharpOptions(documentId, stepId, options)
    },
  )

  return (
    <>
      <OverlayHint documentId={documentId} step={step} />
      {/* biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the form's fields, so this only saves the pending edit when focus leaves them */}
      <div onBlur={flush}>
        <SharpOptionsForm op={step.op} options={draft} onChange={change} />
      </div>
      {supportsBlend(step.op) && (
        <SharpBlendOptions documentId={documentId} step={step} />
      )}
      {isSubjectResize(step) && (
        <AiRunControl documentId={documentId} stepId={stepId} />
      )}
    </>
  )
}

interface DocumentLutOptionsProps {
  documentId: string
  step: LutStep
}

function DocumentLutOptions({
  documentId,
  step,
}: DocumentLutOptionsProps): React.JSX.Element {
  const stepId = step.id
  const handleLutChange = useCallback(
    (lutId: string | null, input: LutInput): void => {
      setLut(documentId, stepId, lutId, input)
    },
    [documentId, stepId],
  )
  const handleBlendChange = useCallback(
    (blend: StepBlend): void => {
      setStepBlend(documentId, stepId, blend)
    },
    [documentId, stepId],
  )
  return (
    <LutStepOptions
      step={step}
      onLutChange={handleLutChange}
      onBlendChange={handleBlendChange}
    />
  )
}

function SharpBlendOptions({
  documentId,
  step,
}: SharpStepOptionsProps): React.JSX.Element {
  const stepId = step.id
  const { draft, change, flush } = useStepDraft<StepBlend>(
    step.blend ?? DEFAULT_STEP_BLEND,
    (blend) => {
      setStepBlend(documentId, stepId, blend)
    },
  )

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the form's fields, so this only saves the pending edit when focus leaves them
    <div onBlur={flush}>
      <StepBlendForm blend={draft} onChange={change} />
    </div>
  )
}

function UpscaleStepOptions({
  documentId,
  step,
  catalogue,
}: UpscaleStepOptionsProps): React.JSX.Element {
  const stepId = step.id
  const { draft, change, flush } = useStepDraft<UpscaleSettings>(
    step.settings,
    (settings) => {
      setAiSettings(documentId, stepId, { tool: AiToolId.Upscale, settings })
    },
  )

  return (
    <>
      {/* biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the form's fields, so this only saves the pending edit when focus leaves them */}
      <div onBlur={flush}>
        <UpscaleSettingsForm
          catalogue={catalogue}
          settings={draft}
          onChange={change}
        />
      </div>
      <AiRunControl documentId={documentId} stepId={stepId} />
    </>
  )
}

function DenoiseStepOptions({
  documentId,
  step,
  catalogue,
}: DenoiseStepOptionsProps): React.JSX.Element {
  const stepId = step.id

  const handleChange = useCallback(
    (settings: DenoiseSettings): void => {
      setAiSettings(documentId, stepId, { tool: AiToolId.Denoise, settings })
    },
    [documentId, stepId],
  )

  return (
    <>
      <DenoiseSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleChange}
      />
      <AiRunControl documentId={documentId} stepId={stepId} />
    </>
  )
}

function FaceRestoreStepOptions({
  documentId,
  step,
  catalogue,
}: FaceRestoreStepOptionsProps): React.JSX.Element {
  const stepId = step.id

  const handleChange = useCallback(
    (settings: FaceRestoreSettings): void => {
      setAiSettings(documentId, stepId, {
        tool: AiToolId.FaceRestore,
        settings,
      })
    },
    [documentId, stepId],
  )

  return (
    <>
      <FaceRestoreSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleChange}
      />
      <AiRunControl documentId={documentId} stepId={stepId} />
    </>
  )
}

function ColouriseStepOptions({
  documentId,
  step,
  catalogue,
}: ColouriseStepOptionsProps): React.JSX.Element {
  const stepId = step.id

  const handleChange = useCallback(
    (settings: ColouriseSettings): void => {
      setAiSettings(documentId, stepId, { tool: AiToolId.Colourise, settings })
    },
    [documentId, stepId],
  )

  return (
    <>
      <ColouriseSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleChange}
      />
      <AiRunControl documentId={documentId} stepId={stepId} />
    </>
  )
}

function DeblurStepOptions({
  documentId,
  step,
  catalogue,
}: DeblurStepOptionsProps): React.JSX.Element {
  const stepId = step.id

  const handleChange = useCallback(
    (settings: DeblurSettings): void => {
      setAiSettings(documentId, stepId, { tool: AiToolId.Deblur, settings })
    },
    [documentId, stepId],
  )

  return (
    <>
      <DeblurSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleChange}
      />
      <AiRunControl documentId={documentId} stepId={stepId} />
    </>
  )
}

function LowLightStepOptions({
  documentId,
  step,
  catalogue,
}: LowLightStepOptionsProps): React.JSX.Element {
  const stepId = step.id

  const handleChange = useCallback(
    (settings: LowLightSettings): void => {
      setAiSettings(documentId, stepId, { tool: AiToolId.LowLight, settings })
    },
    [documentId, stepId],
  )

  return (
    <>
      <LowLightSettingsForm
        catalogue={catalogue}
        settings={step.settings}
        onChange={handleChange}
      />
      <AiRunControl documentId={documentId} stepId={stepId} />
    </>
  )
}

interface ContainerOptionsProps {
  documentId: string
  group: ContainerStep
}

const EMBEDDED_SWITCH = 'Embedded document layer'

/** Where an embedded document layer is placed on the picture around it. */
function EmbeddedPlacement({
  documentId,
  embedded,
}: {
  documentId: string
  embedded: EmbeddedDocumentStep
}): React.JSX.Element {
  const stepId = embedded.id
  const { draft, change, flush } = useStepDraft<LayerSettings>(
    layerSettingsOf(embedded),
    (settings) => {
      setLayerSettings(documentId, stepId, settings)
    },
  )
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: blur bubbles from the form's fields, so this only saves the pending edit when focus leaves them
    <div onBlur={flush}>
      <LayerSettingsForm settings={draft} onChange={change} />
    </div>
  )
}

/** What a group or an embedded document layer offers: no options of its own, only the steps in it, whether it is an embedded document layer and where that is placed, and taking its steps out. */
function ContainerStepOptions({
  documentId,
  group,
}: ContainerOptionsProps): React.JSX.Element {
  const switchId = useId()
  const groupId = group.id
  const embedded = group.kind === PipelineStepKind.EmbeddedDocument
  const count = group.steps.length

  function handleUngroup(): void {
    ungroupSteps(documentId, groupId)
  }

  function handleEmbedded(checked: boolean): void {
    setEmbedded(documentId, groupId, checked)
  }

  return (
    <div className="flex flex-col gap-3 pt-3">
      <p className="px-4 text-caption text-muted-foreground">
        Holds {count} {count === 1 ? 'step' : 'steps'}. Switching it off
        switches off every step in it. Drag steps in or out in the sidebar.
      </p>
      <div className="flex items-start gap-3 px-4">
        <Switch
          id={switchId}
          checked={embedded}
          onCheckedChange={handleEmbedded}
        />
        <div className="flex flex-col gap-1">
          <Label htmlFor={switchId}>{EMBEDDED_SWITCH}</Label>
          <p className="text-caption text-muted-foreground">
            A document inside this one: its steps draw on a blank canvas of the
            same size and act on that picture only, and the result is placed on
            the picture like a layer. A group cannot hold one.
          </p>
        </div>
      </div>
      {group.kind === PipelineStepKind.EmbeddedDocument && (
        <EmbeddedPlacement documentId={documentId} embedded={group} />
      )}
      <div className="px-4 pb-4">
        <Button variant="secondary" size="sm" onClick={handleUngroup}>
          {embedded ? 'Take the steps out' : 'Ungroup'}
        </Button>
      </div>
    </div>
  )
}

interface MaskEditorProps {
  documentId: string
  step: PipelineStep
  pipeline: Pipeline
}

/** The options of a step's own mask while it is edited, in place of the step's (painting decision 26). */
function MaskEditor({
  documentId,
  step,
  pipeline,
}: MaskEditorProps): React.JSX.Element {
  return (
    <div className="flex flex-col">
      <h2 className="px-4 pt-4 text-title-sm">
        Mask of {pipelineStepTitle(step)}
      </h2>
      <OwnMaskOptions
        key={`mask-${step.id}`}
        documentId={documentId}
        step={step}
        targets={selectionTargets(pipeline, step.id)}
        destinations={maskDestinations(pipeline, step.id)}
        sources={colourSources(pipeline, step)}
      />
    </div>
  )
}

/** The options of the step selected in the sidebar, or of its mask while that is edited. */
export function StepOptions({
  documentId,
  catalogues,
}: StepOptionsProps): React.JSX.Element {
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const maskPicked = useUiStore(
    (state) => state.maskPicked[documentId] ?? false,
  )
  const preview = usePreview(documentId)
  const step =
    preview && selectedId !== undefined
      ? findStep(preview.pipeline, selectedId)?.step
      : undefined
  const skipped = preview?.problems.find(
    ({ stepId }) => stepId === selectedId,
  )?.message
  const upscaleCatalogue = catalogueFor(catalogues, AiToolId.Upscale)
  const denoiseCatalogue = catalogueFor(catalogues, AiToolId.Denoise)
  const faceRestoreCatalogue = catalogueFor(catalogues, AiToolId.FaceRestore)
  const colouriseCatalogue = catalogueFor(catalogues, AiToolId.Colourise)
  const deblurCatalogue = catalogueFor(catalogues, AiToolId.Deblur)
  const lowLightCatalogue = catalogueFor(catalogues, AiToolId.LowLight)
  const sizeBefore = usePictureSizeBefore(documentId, selectedId)
  const handleReset = useCallback(
    (change: DocumentChange): void => {
      applyStepChange(documentId, change)
    },
    [documentId],
  )

  if (!step || !preview) {
    return (
      <p className="p-4 text-body-md text-muted-foreground">
        Select a step in the sidebar, or add one from Tools.
      </p>
    )
  }

  if (maskPicked && step.kind !== PipelineStepKind.MaskLayer) {
    return (
      <MaskEditor
        documentId={documentId}
        step={step}
        pipeline={preview.pipeline}
      />
    )
  }

  return (
    <div className="flex flex-col">
      <h2 className="px-4 pt-4 text-title-sm">{pipelineStepLabel(step)}</h2>
      <div className="px-4 pt-3">
        <StepNameField
          key={step.id}
          name={step.name}
          fallback={pipelineStepLabel(step)}
          onRename={(name) => {
            renameStep(documentId, step.id, name)
          }}
        />
      </div>
      {skipped !== undefined &&
        step.kind !== PipelineStepKind.PortraitFocus && (
          <p role="status" className="px-4 pt-2 text-caption text-destructive">
            {skipped}
          </p>
        )}
      {!step.enabled && (
        <p className="px-4 pt-2 text-caption text-muted-foreground">
          This step is off.
        </p>
      )}
      {isContainerStep(step) && (
        <ContainerStepOptions documentId={documentId} group={step} />
      )}
      {isLayerStep(step) && (
        <LayerStepOptions
          key={step.id}
          documentId={documentId}
          step={step}
          sources={preview.document.sources}
        />
      )}
      {step.kind === PipelineStepKind.Sharp && (
        <SharpStepOptions key={step.id} documentId={documentId} step={step} />
      )}
      {step.kind === PipelineStepKind.MaskLayer && (
        <MaskLayerStepOptions
          documentId={documentId}
          step={step}
          targets={selectionTargets(preview.pipeline, step.id)}
          destinations={maskDestinations(preview.pipeline, step.id)}
          sources={colourSources(preview.pipeline, step)}
        />
      )}
      {step.kind === PipelineStepKind.Lut && (
        <DocumentLutOptions key={step.id} documentId={documentId} step={step} />
      )}
      {step.kind === PipelineStepKind.PortraitFocus && (
        <PortraitFocusOptions
          key={step.id}
          documentId={documentId}
          step={step}
          outOfDate={preview.outOfDateDepths.includes(step.id)}
        />
      )}
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.Upscale &&
        upscaleCatalogue?.tool === AiToolId.Upscale && (
          <UpscaleStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={upscaleCatalogue}
          />
        )}
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.Denoise &&
        denoiseCatalogue?.tool === AiToolId.Denoise && (
          <DenoiseStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={denoiseCatalogue}
          />
        )}
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.FaceRestore &&
        faceRestoreCatalogue?.tool === AiToolId.FaceRestore && (
          <FaceRestoreStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={faceRestoreCatalogue}
          />
        )}
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.Colourise &&
        colouriseCatalogue?.tool === AiToolId.Colourise && (
          <ColouriseStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={colouriseCatalogue}
          />
        )}
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.Deblur &&
        deblurCatalogue?.tool === AiToolId.Deblur && (
          <DeblurStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={deblurCatalogue}
          />
        )}
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.LowLight &&
        lowLightCatalogue?.tool === AiToolId.LowLight && (
          <LowLightStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={lowLightCatalogue}
          />
        )}
      <StepResetButton
        pipeline={preview.pipeline}
        step={step}
        catalogues={catalogues}
        size={sizeBefore}
        onReset={handleReset}
      />
    </div>
  )
}
