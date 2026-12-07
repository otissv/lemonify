import { useCallback, useId } from 'react'

import { AnchorGrid, COMPASS_POINTS } from '@/components/ui/anchor-grid'
import { Label } from '@/components/ui/label'

import type { MaskStep } from '@/features/masks/mask'
import {
  MASK_GRADIENT_TYPES,
  MASK_IMAGE_CHANNELS,
  MAX_LEVELS_GAMMA,
  MIN_LEVELS_GAMMA,
} from '@/features/masks/mask'
import type { MaskImageChannel } from '@/features/masks/mask'
import {
  MaskChoice,
  MaskNumberField,
  MaskTextField,
} from '@/features/masks/mask-fields'
import type { SelectionMode } from '@/features/painting/selection-modes'
import { LAYER_FITS } from '@/features/pipeline/layer'
import type { LayerAnchor, LayerFit } from '@/features/pipeline/layer'
import { FIT_LABELS } from '@/features/tools/layer-settings-form'
import { BYTE_MAX, PERCENT } from '@/lib/numbers'

/** What a part's fields send: the part changed, answered with whether the mask took it. */
type PartChange = (step: MaskStep) => boolean

type StepOf<Op extends MaskStep['op']> = Extract<MaskStep, { op: Op }>
type JoinedStep = StepOf<'shape' | 'gradient' | 'image'>
type Point = [number, number]
type GradientType = (typeof MASK_GRADIENT_TYPES)[number]

interface PartFieldsProps<Step> {
  step: Step
  onChange: PartChange
}

const MODE_CHOICES: ReadonlyArray<{ value: SelectionMode; label: string }> = [
  { value: 'add', label: 'Add' },
  { value: 'subtract', label: 'Subtract' },
  { value: 'intersect', label: 'Intersect' },
]
const GRADIENT_LABELS: Readonly<Record<GradientType, string>> = {
  linear: 'Linear',
  radial: 'Radial',
}
const GRADIENT_CHOICES = MASK_GRADIENT_TYPES.map((value) => ({
  value,
  label: GRADIENT_LABELS[value],
}))
const CHANNEL_LABELS: Readonly<Record<MaskImageChannel, string>> = {
  brightness: 'Brightness',
  alpha: 'Transparency',
}
const CHANNEL_CHOICES = MASK_IMAGE_CHANNELS.map((value) => ({
  value,
  label: CHANNEL_LABELS[value],
}))

/** How a part joins the steps before it, and how strongly (masks decision 18). */
function JoinFields({
  step,
  onChange,
}: PartFieldsProps<JoinedStep>): React.JSX.Element {
  const handleMode = useCallback(
    (mode: SelectionMode): void => {
      onChange({ ...step, mode })
    },
    [step, onChange],
  )
  const handleStrength = useCallback(
    (_name: 'strength', strength: number): boolean =>
      onChange({ ...step, strength }),
    [step, onChange],
  )
  return (
    <>
      <MaskChoice
        label="Joins"
        value={step.mode}
        choices={MODE_CHOICES}
        onChoose={handleMode}
      />
      <MaskNumberField
        name="strength"
        label="Strength (%)"
        value={step.strength}
        min={0}
        max={PERCENT}
        onCommit={handleStrength}
      />
    </>
  )
}

interface PointFieldsProps<Name extends string> {
  /** The point's field, such as `from`, given back with each change. */
  name: Name
  /** Its label before x and y, such as "From". */
  label: string
  point: Point
  onChange: (name: Name, point: Point) => boolean
}

/** A point's x and y, labelled such as "From x" and "From y". */
function PointFields<Name extends string>({
  name,
  label,
  point,
  onChange,
}: PointFieldsProps<Name>): React.JSX.Element {
  const handleAxis = useCallback(
    (axis: 'x' | 'y', value: number): boolean =>
      onChange(name, axis === 'x' ? [value, point[1]] : [point[0], value]),
    [name, point, onChange],
  )
  return (
    <div className="grid grid-cols-2 gap-2">
      <MaskNumberField
        name="x"
        label={`${label} x`}
        value={point[0]}
        onCommit={handleAxis}
      />
      <MaskNumberField
        name="y"
        label={`${label} y`}
        value={point[1]}
        onCommit={handleAxis}
      />
    </div>
  )
}

function ShapeNumbers({
  step,
  onChange,
}: PartFieldsProps<StepOf<'shape'>>): React.JSX.Element {
  const { shape } = step
  const handlePoint = useCallback(
    (name: 'from' | 'to' | 'centre' | 'radii', point: Point): boolean => {
      if (shape.kind === 'rectangle' && (name === 'from' || name === 'to'))
        return onChange({ ...step, shape: { ...shape, [name]: point } })
      if (shape.kind === 'ellipse' && (name === 'centre' || name === 'radii'))
        return onChange({ ...step, shape: { ...shape, [name]: point } })
      return false
    },
    [step, shape, onChange],
  )
  if (shape.kind === 'rectangle')
    return (
      <>
        <PointFields
          name="from"
          label="From"
          point={shape.from}
          onChange={handlePoint}
        />
        <PointFields
          name="to"
          label="To"
          point={shape.to}
          onChange={handlePoint}
        />
      </>
    )
  if (shape.kind === 'ellipse')
    return (
      <>
        <PointFields
          name="centre"
          label="Centre"
          point={shape.centre}
          onChange={handlePoint}
        />
        <PointFields
          name="radii"
          label="Radius"
          point={shape.radii}
          onChange={handlePoint}
        />
      </>
    )
  if (shape.kind === 'lasso')
    return <LassoPoints step={step} points={shape.points} onChange={onChange} />
  return (
    <p className="text-caption text-muted-foreground">
      Its outline stays as it was made; how it joins and its strength can be
      set.
    </p>
  )
}

interface LassoPointsProps extends PartFieldsProps<StepOf<'shape'>> {
  points: Point[]
}

function LassoPoints({
  step,
  points,
  onChange,
}: LassoPointsProps): React.JSX.Element {
  const handlePoints = useCallback(
    (_name: 'points', next: Point[]): boolean =>
      onChange({ ...step, shape: { kind: 'lasso', points: next } }),
    [step, onChange],
  )
  return (
    <MaskTextField
      name="points"
      label="Points"
      value={points}
      format={formatPoints}
      parse={parsePlaces}
      onCommit={handlePoints}
    />
  )
}

/** "0,0 10.5,0 5,8" as places on the canvas, or undefined when it is not written so. */
function parsePlaces(text: string): Point[] | undefined {
  const points: Point[] = []
  for (const pair of text.trim().split(/\s+/)) {
    const [x, y, extra] = pair.split(',').map(Number)
    if (x === undefined || y === undefined || extra !== undefined)
      return undefined
    if (!Number.isFinite(x) || !Number.isFinite(y)) return undefined
    points.push([x, y])
  }
  return points
}

function ShapeFields(
  props: PartFieldsProps<StepOf<'shape'>>,
): React.JSX.Element {
  return (
    <>
      <ShapeNumbers {...props} />
      <JoinFields {...props} />
    </>
  )
}

function GradientFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'gradient'>>): React.JSX.Element {
  const { gradient } = step
  const handleType = useCallback(
    (type: GradientType): void => {
      onChange({ ...step, gradient: { ...gradient, type } })
    },
    [step, gradient, onChange],
  )
  const handlePoint = useCallback(
    (name: 'from' | 'to', point: Point): boolean =>
      onChange({ ...step, gradient: { ...gradient, [name]: point } }),
    [step, gradient, onChange],
  )
  return (
    <>
      <MaskChoice
        label="Kind"
        value={gradient.type}
        choices={GRADIENT_CHOICES}
        onChoose={handleType}
      />
      <PointFields
        name="from"
        label="From"
        point={gradient.from}
        onChange={handlePoint}
      />
      <PointFields
        name="to"
        label="To"
        point={gradient.to}
        onChange={handlePoint}
      />
      <JoinFields step={step} onChange={onChange} />
    </>
  )
}

type PlacementName = 'x' | 'y' | 'scale' | 'rotation'

const FIT_CHOICES = LAYER_FITS.map((value) => ({
  value,
  label: FIT_LABELS[value],
}))

function ImageFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'image'>>): React.JSX.Element {
  const { image } = step
  const handleChannel = useCallback(
    (channel: MaskImageChannel): void => {
      onChange({ ...step, image: { ...image, channel } })
    },
    [step, image, onChange],
  )
  const handlePlacement = useCallback(
    (name: PlacementName, value: number): boolean =>
      onChange({ ...step, image: { ...image, [name]: value } }),
    [step, image, onChange],
  )
  const handleFit = useCallback(
    (fit: LayerFit): void => {
      onChange({ ...step, image: { ...image, fit } })
    },
    [step, image, onChange],
  )
  const handleAnchor = useCallback(
    (anchor: LayerAnchor): void => {
      onChange({ ...step, image: { ...image, anchor } })
    },
    [step, image, onChange],
  )
  const anchorId = useId()
  return (
    <>
      <MaskChoice
        label="Uses the image's"
        value={image.channel}
        choices={CHANNEL_CHOICES}
        onChoose={handleChannel}
      />
      <MaskChoice
        label="Fit"
        value={image.fit}
        choices={FIT_CHOICES}
        onChoose={handleFit}
      />
      <div className="flex flex-col gap-2">
        <Label id={anchorId}>Anchor</Label>
        <AnchorGrid
          labelledBy={anchorId}
          points={COMPASS_POINTS}
          value={image.anchor}
          onChange={handleAnchor}
        />
      </div>
      <div className="grid grid-cols-2 gap-2">
        <MaskNumberField
          name="x"
          label="X"
          value={image.x}
          onCommit={handlePlacement}
        />
        <MaskNumberField
          name="y"
          label="Y"
          value={image.y}
          onCommit={handlePlacement}
        />
        <MaskNumberField
          name="scale"
          label="Scale (%)"
          value={image.scale}
          onCommit={handlePlacement}
        />
        <MaskNumberField
          name="rotation"
          label="Rotation (°)"
          value={image.rotation}
          onCommit={handlePlacement}
        />
      </div>
      <JoinFields step={step} onChange={onChange} />
    </>
  )
}

function RadiusFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'feather' | 'blur' | 'smooth'>>): React.JSX.Element {
  const handleRadius = useCallback(
    (_name: 'radius', radius: number): boolean => onChange({ ...step, radius }),
    [step, onChange],
  )
  return (
    <MaskNumberField
      name="radius"
      label="Radius (px)"
      value={step.radius}
      onCommit={handleRadius}
    />
  )
}

function GrowFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'grow'>>): React.JSX.Element {
  const handleBy = useCallback(
    (_name: 'by', by: number): boolean =>
      onChange({ ...step, by: Math.round(by) }),
    [step, onChange],
  )
  return (
    <MaskNumberField
      name="by"
      label="Pixels (below 0 shrinks)"
      value={step.by}
      onCommit={handleBy}
    />
  )
}

function ContrastFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'contrast'>>): React.JSX.Element {
  const handleAmount = useCallback(
    (_name: 'amount', amount: number): boolean =>
      onChange({ ...step, amount: Math.round(amount) }),
    [step, onChange],
  )
  return (
    <MaskNumberField
      name="amount"
      label="Contrast (%)"
      value={step.amount}
      onCommit={handleAmount}
    />
  )
}

function ShiftEdgeFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'shift-edge'>>): React.JSX.Element {
  const handleBy = useCallback(
    (_name: 'by', by: number): boolean =>
      onChange({ ...step, by: Math.round(by) }),
    [step, onChange],
  )
  return (
    <MaskNumberField
      name="by"
      label="Shift (%, below 0 moves it in)"
      value={step.by}
      onCommit={handleBy}
    />
  )
}

type ToneName = 'inputBlack' | 'inputWhite' | 'outputBlack' | 'outputWhite'

const TONE_FIELDS: ReadonlyArray<readonly [ToneName, string]> = [
  ['inputBlack', 'Input black'],
  ['inputWhite', 'Input white'],
  ['outputBlack', 'Output black'],
  ['outputWhite', 'Output white'],
]

function LevelsFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'levels'>>): React.JSX.Element {
  const handleTone = useCallback(
    (name: ToneName, tone: number): boolean =>
      onChange({ ...step, [name]: Math.round(tone) }),
    [step, onChange],
  )
  const handleGamma = useCallback(
    (_name: 'gamma', gamma: number): boolean => onChange({ ...step, gamma }),
    [step, onChange],
  )
  return (
    <div className="grid grid-cols-2 gap-2">
      {TONE_FIELDS.map(([name, label]) => (
        <MaskNumberField
          key={name}
          name={name}
          label={label}
          value={step[name]}
          min={0}
          max={BYTE_MAX}
          onCommit={handleTone}
        />
      ))}
      <MaskNumberField
        name="gamma"
        label="Gamma"
        value={step.gamma}
        min={MIN_LEVELS_GAMMA}
        max={MAX_LEVELS_GAMMA}
        onCommit={handleGamma}
      />
    </div>
  )
}

function formatPoints(points: ReadonlyArray<Point>): string {
  return points.map(([x, y]) => `${x},${y}`).join(' ')
}

/** "0,0 128,160 255,255" as points, or undefined when it is not written so. */
export function parsePoints(text: string): Point[] | undefined {
  const points: Point[] = []
  for (const pair of text.trim().split(/\s+/)) {
    const [x, y, extra] = pair.split(',').map(Number)
    if (x === undefined || y === undefined || extra !== undefined)
      return undefined
    if (!Number.isInteger(x) || !Number.isInteger(y)) return undefined
    points.push([x, y])
  }
  return points
}

function CurvesFields({
  step,
  onChange,
}: PartFieldsProps<StepOf<'curves'>>): React.JSX.Element {
  const handlePoints = useCallback(
    (_name: 'points', points: Point[]): boolean =>
      onChange({ ...step, points }),
    [step, onChange],
  )
  return (
    <MaskTextField
      name="points"
      label="Points (x,y …)"
      value={step.points}
      format={formatPoints}
      parse={parsePoints}
      onCommit={handlePoints}
    />
  )
}

/** Whether a part has numbers or choices to edit: a painting and an invert have none. */
export function isEditablePart(step: MaskStep): boolean {
  return step.op !== 'painting' && step.op !== 'invert'
}

/** The fields of one part of a mask's list, by what kind of part it is. */
export function MaskPartFields({
  step,
  onChange,
}: PartFieldsProps<MaskStep>): React.JSX.Element | null {
  switch (step.op) {
    case 'shape':
      return <ShapeFields step={step} onChange={onChange} />
    case 'gradient':
      return <GradientFields step={step} onChange={onChange} />
    case 'image':
      return <ImageFields step={step} onChange={onChange} />
    case 'feather':
    case 'blur':
    case 'smooth':
      return <RadiusFields step={step} onChange={onChange} />
    case 'grow':
      return <GrowFields step={step} onChange={onChange} />
    case 'contrast':
      return <ContrastFields step={step} onChange={onChange} />
    case 'shift-edge':
      return <ShiftEdgeFields step={step} onChange={onChange} />
    case 'levels':
      return <LevelsFields step={step} onChange={onChange} />
    case 'curves':
      return <CurvesFields step={step} onChange={onChange} />
    case 'painting':
    case 'invert':
      return null
  }
}
