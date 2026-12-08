import { useCallback, useId } from 'react'

import { OverlayHint } from '@/features/overlay/overlay-hint'
import { AiRunControl } from '@/features/ai/ai-run-control'
import { catalogueFor } from '@/features/ai/ai-defaults'
import type { AiCatalogues } from '@/features/ai/ai-defaults'
import { AiToolId } from '@/features/ai/ai-tools'
import type { AiCatalogue } from '@/features/ai/ai-tools'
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
  PipelineStep,
  SharpStep,
} from '@/features/pipeline/pipeline'
import { maskOf } from '@/features/masks/mask'
import type { Mask, StepMask } from '@/features/masks/mask'
import { MaskOptions } from '@/features/masks/mask-options'
import { StepMaskOptions } from '@/features/masks/step-mask-options'
import { ApplyMaskButton } from '@/features/masks/apply-mask-button'
import { MaskFromSelectionButtons } from '@/features/masks/mask-from-selection-buttons'
import { LoadMaskControl } from '@/features/masks/load-mask-control'
import type { SelectionTarget } from '@/features/masks/load-mask-selection'
import {
  colourSources,
  maskDestinations,
  selectionTargets,
} from '@/features/masks/selection-targets'
import { MaskColourRange } from '@/features/masks/mask-colour-range'
import { MaskRemoveBackground } from '@/features/masks/mask-remove-background'
import { MaskTransferControl } from '@/features/masks/mask-transfer-control'
import type { MaskDestination } from '@/features/masks/mask-transfer-menu'
import {
  applyMask,
  maskFromSelection,
} from '@/features/painting/painting-actions'
import { isPixelLayer } from '@/features/pipeline/layer-kinds'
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
import { pipelineStepLabel } from '@/features/pipeline/step-problems'
import { usePreview } from '@/features/pipeline/use-preview'
import { useStepDraft } from '@/features/pipeline/use-step-draft'
import { usePictureSizeBefore } from '@/features/pipeline/use-step-thumbnails'
import { UpscaleSettingsForm } from '@/features/upscale/upscale-settings-form'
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
    <>
      <MaskOptions mask={step.mask} onChange={handleChange}>
        <MaskColourRange
          documentId={documentId}
          stepId={stepId}
          layers={sources}
          mask={step.mask}
          onChange={handleChange}
        />
        <MaskRemoveBackground
          documentId={documentId}
          stepId={stepId}
          layers={sources}
          joinable
        />
      </MaskOptions>
      <div className="px-4 pt-4">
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
      </div>
    </>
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

/** The pixel layer a step's new mask, which follows it, is made from: the layer itself. */
function ownLayer(
  sources: ReadonlyArray<SelectionTarget>,
  stepId: string,
): SelectionTarget[] {
  return sources.filter((source) => source.id === stepId)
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
  const ownMask =
    step.kind === PipelineStepKind.MaskLayer ? undefined : step.mask
  const handleMaskParts = useCallback(
    (next: Mask): void => {
      if (ownMask === undefined) return
      setOwnMask(documentId, stepId, {
        ...next,
        enabled: ownMask.enabled,
        pinned: ownMask.pinned,
      })
    },
    [documentId, stepId, ownMask],
  )
  const handleApply = useCallback((): void => {
    void applyMask(documentId, stepId)
  }, [documentId, stepId])
  const handleFromSelection = useCallback(
    (hide: boolean): void => {
      maskFromSelection(documentId, stepId, hide)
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
      parts={
        mask !== undefined && (
          <>
            <MaskColourRange
              documentId={documentId}
              stepId={stepId}
              layers={sources}
              mask={maskOf(mask)}
              onChange={handleMaskParts}
            />
            <MaskRemoveBackground
              documentId={documentId}
              stepId={stepId}
              layers={sources}
              joinable
            />
          </>
        )
      }
      adding={
        isPixelLayer(step) && (
          <>
            {step.selection !== undefined && (
              <MaskFromSelectionButtons onMask={handleFromSelection} />
            )}
            <MaskRemoveBackground
              documentId={documentId}
              stepId={stepId}
              layers={ownLayer(sources, stepId)}
            />
          </>
        )
      }
    >
      {isPixelLayer(step) && <ApplyMaskButton onApply={handleApply} />}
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
  catalogue: AiCatalogue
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
    </>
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

/** The options of the step selected in the sidebar. */
export function StepOptions({
  documentId,
  catalogues,
}: StepOptionsProps): React.JSX.Element {
  const selectedId = useUiStore((state) => state.selectedSteps[documentId])
  const preview = usePreview(documentId)
  const step =
    preview && selectedId !== undefined
      ? findStep(preview.pipeline, selectedId)?.step
      : undefined
  const skipped = preview?.problems.find(
    ({ stepId }) => stepId === selectedId,
  )?.message
  const catalogue = catalogueFor(catalogues, AiToolId.Upscale)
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
      {skipped !== undefined && (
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
      {step.kind === PipelineStepKind.Ai &&
        step.tool === AiToolId.Upscale &&
        catalogue !== undefined && (
          <UpscaleStepOptions
            key={step.id}
            documentId={documentId}
            step={step}
            catalogue={catalogue}
          />
        )}
      <OwnMaskOptions
        targets={selectionTargets(preview.pipeline, step.id)}
        destinations={maskDestinations(preview.pipeline, step.id)}
        sources={colourSources(preview.pipeline, step)}
        key={`mask-${step.id}`}
        documentId={documentId}
        step={step}
      />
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
