import { maskTargetName } from '@/features/layer-tools/layer-target'
import type { MaskTarget } from '@/features/layer-tools/layer-target'
import { useCallback, useEffect, useState } from 'react'

import { addMaskPart, replaceMaskPart } from '@/features/masks/mask-actions'
import type { MaskStep } from '@/features/masks/mask'
import {
  boxShape,
  gradientOf,
  gradientPart,
  polygonShape,
  shapePart,
} from '@/features/masks/mask-part-geometry'
import { useMaskSpace } from '@/features/masks/use-mask-space'
import { BoxEditor, BoxOutline } from '@/features/overlay/box-editor'
import type { Box } from '@/features/overlay/box-geometry'
import { useOverlay } from '@/features/overlay/overlay-context'
import type { Vector } from '@/features/painting/layer-space'
import type { Size } from '@/features/pipeline/layer-geometry'
import { useUiStore } from '@/store/ui-store'

/** How far an arrow key moves the keyboard's point, in canvas pixels, and with Shift held. */
const KEY_STEP = 1
const KEY_STEP_FAR = 10
/** The share of the canvas a box made from the keyboard starts as. */
const KEYBOARD_BOX_SHARE = 0.5
const NO_SIZE = 'Drag to give the shape a size.'
const TOO_FEW = 'A polygon needs at least three corners.'
const NO_LENGTH = 'Drag from where the gradient shows fully to where it ends.'

const ARROWS: Readonly<Record<string, Vector>> = {
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
}

interface MaskPartOverlayProps {
  documentId: string
  /** What the part is added to: a step's mask, a mask layer's, or the selection in Quick Mask. */
  target: MaskTarget
}

function canvasPointOf(
  event: React.PointerEvent<HTMLElement> | React.MouseEvent<HTMLElement>,
  canvas: Size,
): Vector {
  const rect = event.currentTarget.getBoundingClientRect()
  return {
    x: ((event.clientX - rect.left) / rect.width) * canvas.width,
    y: ((event.clientY - rect.top) / rect.height) * canvas.height,
  }
}

function clampTo(point: Vector, canvas: Size): Vector {
  return {
    x: Math.min(canvas.width, Math.max(0, point.x)),
    y: Math.min(canvas.height, Math.max(0, point.y)),
  }
}

/** The point an arrow key moves the keyboard's point to, or undefined for any other key. */
function movedBy(
  event: React.KeyboardEvent<HTMLElement>,
  point: Vector,
  canvas: Size,
): Vector | undefined {
  const arrow = ARROWS[event.key]
  if (arrow === undefined) return undefined
  const step = event.shiftKey ? KEY_STEP_FAR : KEY_STEP
  return clampTo(
    { x: point.x + arrow.x * step, y: point.y + arrow.y * step },
    canvas,
  )
}

function boxBetween(from: Vector, to: Vector): Box {
  return {
    left: Math.min(from.x, to.x),
    top: Math.min(from.y, to.y),
    width: Math.abs(to.x - from.x),
    height: Math.abs(to.y - from.y),
  }
}

/** The points drawn so far, as a line or a closed outline on the canvas, and the keyboard's point. */
function PartPreview({
  canvas,
  points,
  closed,
  cursor,
}: {
  canvas: Size
  points: ReadonlyArray<Vector>
  closed: boolean
  cursor: Vector | undefined
}): React.JSX.Element {
  const { size } = useOverlay()
  const line = points.map(({ x, y }) => `${x},${y}`).join(' ')
  return (
    <svg
      aria-hidden="true"
      data-slot="mask-part-preview"
      className="pointer-events-none absolute inset-0 size-full overflow-visible"
      viewBox={`0 0 ${canvas.width} ${canvas.height}`}
      preserveAspectRatio="none"
      width={size.width}
      height={size.height}
    >
      {closed ? (
        <polygon
          points={line}
          className="fill-white/20 stroke-foreground"
          vectorEffect="non-scaling-stroke"
        />
      ) : (
        <polyline
          points={line}
          fill="none"
          className="stroke-foreground"
          vectorEffect="non-scaling-stroke"
        />
      )}
      {cursor === undefined ? null : (
        <circle
          cx={cursor.x}
          cy={cursor.y}
          r={3}
          className="fill-background stroke-foreground"
          vectorEffect="non-scaling-stroke"
        />
      )}
    </svg>
  )
}

/** Says what happened to the last part, for assistive technology and when it was refused. */
function PartNotice({ notice }: { notice: string }): React.JSX.Element {
  return (
    <p role="status" className="sr-only">
      {notice}
    </p>
  )
}

interface MaskBoxOverlayProps extends MaskPartOverlayProps {
  kind: 'rectangle' | 'ellipse'
}

/** A box added to the mask, in the overlay's pixels, and the part it made, which a move or resize replaces. */
interface AddedBox {
  box: Box
  part: MaskStep
}

/**
 * A rectangle or ellipse drawn on a mask (masks decisions 18 and 23): dragged
 * out on the canvas, or with Enter made in the middle, and added to the
 * mask's list as one change the moment it is drawn, joined as the tool's
 * settings say, so the picture shows it at once. It stays on the canvas to be
 * moved and resized with `BoxEditor`'s handles and arrow keys, each move one
 * change to that part; Enter or Escape stops editing it.
 */
export function MaskBoxOverlay({
  documentId,
  target,
  kind,
}: MaskBoxOverlayProps): React.JSX.Element | null {
  const space = useMaskSpace(documentId, target)
  const { size } = useOverlay()
  const settings = useUiStore((state) => state.maskPart)
  const [added, setAdded] = useState<AddedBox>()
  const [drag, setDrag] = useState<{ from: Vector; to: Vector }>()
  const [notice, setNotice] = useState('')
  const label = kind === 'rectangle' ? 'Rectangle' : 'Ellipse'

  const partOf = useCallback(
    (drawn: Box): MaskStep | undefined => {
      if (space === undefined) return undefined
      const toCanvas = space.canvas.width / size.width
      const onCanvas = {
        left: drawn.left * toCanvas,
        top: drawn.top * toCanvas,
        width: drawn.width * toCanvas,
        height: drawn.height * toCanvas,
      }
      return shapePart(boxShape(kind, onCanvas, space.frame), settings)
    },
    [kind, settings, size.width, space],
  )

  const add = useCallback(
    (drawn: Box): void => {
      const part = partOf(drawn)
      if (part === undefined) return
      const problem = addMaskPart(documentId, target, part)
      if (problem !== '') {
        setAdded(undefined)
        setNotice(problem)
        return
      }
      setAdded({ box: drawn, part })
      setNotice(`${label} added to ${maskTargetName(target)}.`)
    },
    [documentId, label, partOf, target],
  )

  const handleCommit = useCallback(
    (moved: Box): void => {
      if (added === undefined) return
      const part = partOf(moved)
      if (part === undefined) return
      const problem = replaceMaskPart(documentId, target, added.part, part)
      if (problem !== '') {
        setAdded(undefined)
        setNotice(problem)
        return
      }
      setAdded({ box: moved, part })
    },
    [added, documentId, partOf, target],
  )

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape' && drag !== undefined) {
        event.stopPropagation()
        setDrag(undefined)
      } else if (
        (event.key === 'Escape' || event.key === 'Enter') &&
        added !== undefined
      ) {
        event.stopPropagation()
        setAdded(undefined)
      }
    }
    window.addEventListener('keydown', handleKeyDown, true)
    return () => {
      window.removeEventListener('keydown', handleKeyDown, true)
    }
  }, [added, drag])

  if (space === undefined) return null
  const { canvas } = space
  const toOverlay = size.width / canvas.width

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    setAdded(undefined)
    const at = canvasPointOf(event, canvas)
    setDrag({ from: at, to: at })
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (drag === undefined) return
    event.stopPropagation()
    setDrag({
      from: drag.from,
      to: clampTo(canvasPointOf(event, canvas), canvas),
    })
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (drag === undefined) return
    event.stopPropagation()
    setDrag(undefined)
    const drawn = boxBetween(
      drag.from,
      clampTo(canvasPointOf(event, canvas), canvas),
    )
    if (drawn.width === 0 || drawn.height === 0) {
      setNotice(NO_SIZE)
      return
    }
    add({
      left: drawn.left * toOverlay,
      top: drawn.top * toOverlay,
      width: drawn.width * toOverlay,
      height: drawn.height * toOverlay,
    })
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    if (event.key !== 'Enter' || added !== undefined) return
    event.preventDefault()
    event.stopPropagation()
    add({
      left: (size.width * (1 - KEYBOARD_BOX_SHARE)) / 2,
      top: (size.height * (1 - KEYBOARD_BOX_SHARE)) / 2,
      width: size.width * KEYBOARD_BOX_SHARE,
      height: size.height * KEYBOARD_BOX_SHARE,
    })
  }

  const dragged =
    drag === undefined ? undefined : boxBetween(drag.from, drag.to)
  return (
    <div
      role="application"
      aria-label={`Draw ${kind === 'rectangle' ? 'a rectangle' : 'an ellipse'} on ${maskTargetName(target)}`}
      aria-description={`Drag to draw it, or press Enter to make one in the middle; it is added to ${maskTargetName(target)} at once. Move and resize it after; Enter or Escape stops.`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the overlay is a drawing surface with its own keys
      tabIndex={0}
      data-slot="mask-box-overlay"
      className="pointer-events-auto absolute inset-0 touch-none outline-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      {dragged === undefined ? null : (
        <PartPreview
          canvas={canvas}
          closed
          cursor={undefined}
          points={[
            { x: dragged.left, y: dragged.top },
            { x: dragged.left + dragged.width, y: dragged.top },
            {
              x: dragged.left + dragged.width,
              y: dragged.top + dragged.height,
            },
            { x: dragged.left, y: dragged.top + dragged.height },
          ]}
        />
      )}
      {added === undefined ? null : (
        <BoxEditor
          label={`Mask ${label.toLowerCase()}`}
          box={added.box}
          onCommit={handleCommit}
        >
          <BoxOutline />
        </BoxEditor>
      )}
      <PartNotice notice={notice} />
    </div>
  )
}

/**
 * A polygon drawn on a mask (masks decision 18): each click, or Space at the
 * keyboard's point moved with the arrow keys, adds a corner; Enter or a
 * double click closes it and adds it to the mask's list as one change.
 * Backspace takes the last corner back and Escape drops them all.
 */
export function MaskPolygonOverlay({
  documentId,
  target,
}: MaskPartOverlayProps): React.JSX.Element | null {
  const space = useMaskSpace(documentId, target)
  const settings = useUiStore((state) => state.maskPart)
  const [corners, setCorners] = useState<ReadonlyArray<Vector>>([])
  const [cursor, setCursor] = useState<Vector>()
  const [notice, setNotice] = useState('')

  if (space === undefined) return null
  const { canvas, frame } = space
  const point = cursor ?? { x: canvas.width / 2, y: canvas.height / 2 }

  function close(drawn: ReadonlyArray<Vector>): void {
    setCorners([])
    if (drawn.length < 3) {
      setNotice(TOO_FEW)
      return
    }
    const part = shapePart(polygonShape(drawn, frame), settings)
    setNotice(
      addMaskPart(documentId, target, part) ||
        `Polygon added to ${maskTargetName(target)}.`,
    )
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary || event.detail > 1) return
    event.stopPropagation()
    event.preventDefault()
    setCorners([...corners, canvasPointOf(event, canvas)])
  }

  function handleDoubleClick(event: React.MouseEvent<HTMLElement>): void {
    event.stopPropagation()
    close(corners)
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    const moved = movedBy(event, point, canvas)
    if (moved !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      setCursor(moved)
      return
    }
    if (event.key === ' ') setCorners([...corners, point])
    else if (event.key === 'Enter') close(corners)
    else if (event.key === 'Backspace') setCorners(corners.slice(0, -1))
    else if (event.key === 'Escape' && corners.length > 0) setCorners([])
    else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      role="application"
      aria-label={`Draw a polygon on ${maskTargetName(target)}`}
      aria-description={`Click each corner, or move the point with the arrow keys and press Space. Double-click or press Enter to add it to ${maskTargetName(target)}. Backspace takes the last corner back, Escape drops them all.`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the overlay is a drawing surface with its own keys
      tabIndex={0}
      data-slot="mask-polygon-overlay"
      className="pointer-events-auto absolute inset-0 touch-none outline-none"
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
      onKeyDown={handleKeyDown}
    >
      <PartPreview
        canvas={canvas}
        points={corners}
        closed={false}
        cursor={cursor}
      />
      <PartNotice notice={notice} />
    </div>
  )
}

/**
 * A gradient drawn on a mask (masks decision 18): dragged from where it shows
 * fully to where it shows not at all, or set with Space at the keyboard's
 * point twice, and added to the mask's list as one change on release, its
 * kind and how it joins as the tool's settings say. Escape drops it.
 */
export function MaskGradientOverlay({
  documentId,
  target,
}: MaskPartOverlayProps): React.JSX.Element | null {
  const space = useMaskSpace(documentId, target)
  const settings = useUiStore((state) => state.maskPart)
  const type = useUiStore((state) => state.gradient.type)
  const [from, setFrom] = useState<Vector>()
  const [to, setTo] = useState<Vector>()
  const [cursor, setCursor] = useState<Vector>()
  const [notice, setNotice] = useState('')

  if (space === undefined) return null
  const { canvas, frame } = space
  const point = cursor ?? { x: canvas.width / 2, y: canvas.height / 2 }

  function finish(start: Vector, end: Vector): void {
    setFrom(undefined)
    setTo(undefined)
    if (start.x === end.x && start.y === end.y) {
      setNotice(NO_LENGTH)
      return
    }
    const part = gradientPart(gradientOf(type, start, end, frame), settings)
    setNotice(
      addMaskPart(documentId, target, part) ||
        `Gradient added to ${maskTargetName(target)}.`,
    )
  }

  function handlePointerDown(event: React.PointerEvent<HTMLElement>): void {
    if (event.button !== 0 || !event.isPrimary) return
    event.stopPropagation()
    event.preventDefault()
    event.currentTarget.setPointerCapture(event.pointerId)
    const at = canvasPointOf(event, canvas)
    setFrom(at)
    setTo(at)
  }

  function handlePointerMove(event: React.PointerEvent<HTMLElement>): void {
    if (from === undefined) return
    event.stopPropagation()
    setTo(canvasPointOf(event, canvas))
  }

  function handlePointerUp(event: React.PointerEvent<HTMLElement>): void {
    if (from === undefined) return
    event.stopPropagation()
    finish(from, canvasPointOf(event, canvas))
  }

  function handleKeyDown(event: React.KeyboardEvent<HTMLElement>): void {
    const moved = movedBy(event, point, canvas)
    if (moved !== undefined) {
      event.preventDefault()
      event.stopPropagation()
      setCursor(moved)
      if (from !== undefined) setTo(moved)
      return
    }
    if (event.key === ' ') {
      if (from === undefined) {
        setFrom(point)
        setTo(point)
      } else finish(from, point)
    } else if (event.key === 'Escape' && from !== undefined) {
      setFrom(undefined)
      setTo(undefined)
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  return (
    <div
      role="application"
      aria-label={`Draw a gradient on ${maskTargetName(target)}`}
      aria-description={`Drag from where it shows fully to where it ends, or move the point with the arrow keys and press Space at each end. Escape drops it.`}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: the overlay is a drawing surface with its own keys
      tabIndex={0}
      data-slot="mask-gradient-overlay"
      className="pointer-events-auto absolute inset-0 touch-none outline-none"
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUp}
      onKeyDown={handleKeyDown}
    >
      <PartPreview
        canvas={canvas}
        points={from === undefined || to === undefined ? [] : [from, to]}
        closed={false}
        cursor={cursor}
      />
      <PartNotice notice={notice} />
    </div>
  )
}
