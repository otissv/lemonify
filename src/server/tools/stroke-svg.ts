import type { Stroke } from '@/features/painting/stroke'
import { dabsAlong } from '@/features/painting/dabs'
import { svgRounded } from '@/features/painting/stroke-geometry'
import type { Box, PaintScale } from '@/features/painting/stroke-geometry'
import { PERCENT } from '@/lib/numbers'

/** A stroke that lays its brush down or takes it away, drawn as an SVG. */
export type LaidStroke = Extract<Stroke, { tool: 'paint' | 'eraser' }>

/** One stroke as an SVG the size of its box: its dabs, faded by flow, the whole stroke capped at its opacity and cut to its clip. */
export function strokeSvg(
  stroke: LaidStroke,
  box: Box,
  scale: PaintScale,
): string {
  const { hardness, opacity, flow } = stroke.brush
  const colour = stroke.tool === 'paint' ? stroke.colour : '#000000'
  const fill = hardness >= PERCENT ? colour : 'url(#brush)'
  const gradient =
    hardness >= PERCENT
      ? ''
      : `<radialGradient id="brush"><stop offset="${hardness}%" stop-color="${colour}" stop-opacity="1"/><stop offset="100%" stop-color="${colour}" stop-opacity="0"/></radialGradient>`
  const clip = stroke.clip
    .map(([x, y]) => `${svgRounded(x)},${svgRounded(y)}`)
    .join(' ')
  const circles = dabsAlong(stroke.points, stroke.brush)
    .map(
      ([x, y, r]) =>
        `<circle cx="${svgRounded(x)}" cy="${svgRounded(y)}" r="${svgRounded(r)}"/>`,
    )
    .join('')
  const width = box.right - box.left
  const height = box.bottom - box.top
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
    `<defs>${gradient}<clipPath id="clip"><polygon points="${clip}"/></clipPath></defs>`,
    `<g opacity="${opacity / PERCENT}">`,
    `<g transform="translate(${-box.left} ${-box.top}) scale(${scale.x} ${scale.y})" clip-path="url(#clip)">`,
    `<g fill="${fill}" fill-opacity="${flow / PERCENT}">${circles}</g>`,
    '</g></g></svg>',
  ].join('')
}
