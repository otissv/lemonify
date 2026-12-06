import sharp from 'sharp'
import type { Sharp } from 'sharp'
import { z } from 'zod'

import { ValidationError } from '../../src/server/errors.ts'
import type { Region } from './region.ts'

/** A part of a picture in its own pixels: the canvas's for the whole document. */
export type PixelBox = { x: number; y: number; width: number; height: number }
export type Size = { width: number; height: number }

/** What an agent asks of the preview to look at a detail (agent painting decision 6). */
export type PreviewDetail = {
  /** Only this part of the picture, in its own pixels. */
  crop?: PixelBox
  /** How many preview pixels each of the picture's own pixels takes; 1 when not given. */
  scale?: number
  /** A labelled line every this many of the picture's own pixels, drawn on the preview file only. */
  grid?: number
}

export type GridLine = {
  axis: 'x' | 'y'
  /** Where the line is drawn, in preview pixels. */
  at: number
  /** Where it is, in the picture's own pixels. */
  label: number
}

export type DetailLayout = {
  crop: PixelBox
  /** The crop as a share of the picture, which finds the same part of the picture at whatever size it was made. */
  region: Region
  /** The preview's size in pixels. */
  size: Size
  grid: GridLine[]
}

/** The widest or tallest preview written. */
export const MAX_PREVIEW_SIDE = 8192
/** The closest grid lines are drawn, in preview pixels, so their labels can be read. */
const MIN_GRID_GAP = 12
const PARTS = 4
const CROP_SHAPE =
  'Give the crop as four whole numbers: x,y,width,height in the picture’s own pixels, with a width and height of at least 1.'

export function parseCrop(text: string): PixelBox {
  const parts = text.split(',').map((part) => part.trim())
  const numbers = parts.map(Number)
  const whole = numbers.every((value) => Number.isInteger(value))
  const [x = -1, y = -1, width = 0, height = 0] = numbers
  if (
    parts.length !== PARTS ||
    parts.some((part) => part === '') ||
    !whole ||
    x < 0 ||
    y < 0 ||
    width < 1 ||
    height < 1
  ) {
    throw new ValidationError(CROP_SHAPE)
  }
  return { x, y, width, height }
}

/** The zod fields of the detail options, under the names a command gives them. */
export const DETAIL_FIELDS = {
  crop: z.string().min(1).transform(parseCrop).optional(),
  scale: z.coerce.number().positive().finite().optional(),
  grid: z.coerce.number().int().positive().optional(),
}

function checkedCrop(picture: Size, crop: PixelBox | undefined): PixelBox {
  if (crop === undefined) {
    return { x: 0, y: 0, width: picture.width, height: picture.height }
  }
  if (
    crop.x + crop.width > picture.width ||
    crop.y + crop.height > picture.height
  ) {
    throw new ValidationError(
      `The crop ${crop.x},${crop.y},${crop.width},${crop.height} reaches past the picture, which is ${picture.width} × ${picture.height} pixels.`,
    )
  }
  return crop
}

function previewSize(crop: PixelBox, scale: number): Size {
  const size = {
    width: Math.round(crop.width * scale),
    height: Math.round(crop.height * scale),
  }
  if (size.width < 1 || size.height < 1) {
    throw new ValidationError(
      'The preview would be smaller than a pixel; give a larger scale.',
    )
  }
  if (size.width > MAX_PREVIEW_SIDE || size.height > MAX_PREVIEW_SIDE) {
    throw new ValidationError(
      `The preview would be ${size.width} × ${size.height} pixels; the most is ${MAX_PREVIEW_SIDE} on a side. Crop it or give a smaller scale.`,
    )
  }
  return size
}

function linesAlong(
  axis: 'x' | 'y',
  start: number,
  length: number,
  drawn: number,
  spacing: number,
): GridLine[] {
  const lines: GridLine[] = []
  const first = Math.ceil(start / spacing) * spacing
  for (let label = first; label < start + length; label += spacing) {
    lines.push({
      axis,
      at: Math.round(((label - start) * drawn) / length),
      label,
    })
  }
  return lines
}

/** The grid lines on a preview of `crop` drawn at `size`, one every `spacing` of the picture's own pixels; refused when they would be too close to read. */
export function gridLines(
  crop: PixelBox,
  size: Size,
  spacing: number,
): GridLine[] {
  const gap = Math.min(
    (spacing * size.width) / crop.width,
    (spacing * size.height) / crop.height,
  )
  if (gap < MIN_GRID_GAP) {
    const least = Math.ceil((MIN_GRID_GAP * spacing) / gap)
    throw new ValidationError(
      `The grid lines would be ${Number(gap.toFixed(1))} pixels apart in the preview; give a spacing of at least ${least}, or a larger scale.`,
    )
  }
  return [
    ...linesAlong('x', crop.x, crop.width, size.width, spacing),
    ...linesAlong('y', crop.y, crop.height, size.height, spacing),
  ]
}

/** Where the part of the picture asked for lands in the preview, checked against the picture's own size. */
export function detailLayout(
  picture: Size,
  detail: PreviewDetail,
): DetailLayout {
  const crop = checkedCrop(picture, detail.crop)
  const size = previewSize(crop, detail.scale ?? 1)
  return {
    crop,
    region: {
      x: crop.x / picture.width,
      y: crop.y / picture.height,
      width: crop.width / picture.width,
      height: crop.height / picture.height,
    },
    size,
    grid: detail.grid === undefined ? [] : gridLines(crop, size, detail.grid),
  }
}

const LINE = 'rgb(255,0,255)'
const LABEL_SIZE = 10
const LABEL_INSET = 2

function gridSvg(lines: ReadonlyArray<GridLine>, size: Size): string {
  const parts: string[] = []
  for (const line of lines) {
    const position = line.at + 0.5
    if (line.axis === 'x') {
      parts.push(
        `<line x1="${position}" y1="0" x2="${position}" y2="${size.height}"/>`,
        `<text x="${line.at + LABEL_INSET}" y="${LABEL_SIZE}">${line.label}</text>`,
      )
    } else {
      parts.push(
        `<line x1="0" y1="${position}" x2="${size.width}" y2="${position}"/>`,
        `<text x="${LABEL_INSET}" y="${line.at + LABEL_SIZE + LABEL_INSET}">${line.label}</text>`,
      )
    }
  }
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}"><g stroke="${LINE}" stroke-width="1" shape-rendering="crispEdges" font-family="sans-serif" font-size="${LABEL_SIZE}" paint-order="stroke" stroke-linejoin="round"><style>text{fill:white;stroke:black;stroke-width:2px}</style>${parts.join('')}</g></svg>`
}

/**
 * The picture cut to the layout's crop and drawn at its size, each pixel kept
 * sharp when it is made bigger so a detail can be seen, with the grid drawn
 * over it. Works on the preview file only; the document is never touched.
 */
export async function detailedPicture(
  picture: Buffer,
  layout: DetailLayout,
): Promise<Sharp> {
  const image = sharp(picture)
  const { width = 0, height = 0 } = await image.metadata()
  const area = {
    left: Math.round(layout.region.x * width),
    top: Math.round(layout.region.y * height),
    width: Math.max(1, Math.round(layout.region.width * width)),
    height: Math.max(1, Math.round(layout.region.height * height)),
  }
  const enlarged = layout.size.width >= area.width
  const resized = await image
    .extract(area)
    .resize({
      ...layout.size,
      fit: 'fill',
      kernel: enlarged ? 'nearest' : 'lanczos3',
    })
    .png()
    .toBuffer()
  if (layout.grid.length === 0) return sharp(resized)
  return sharp(resized).composite([
    { input: Buffer.from(gridSvg(layout.grid, layout.size)) },
  ])
}
