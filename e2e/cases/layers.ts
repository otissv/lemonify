import {
  LAYER_ANCHORS,
  LAYER_BLENDS,
  LAYER_FITS,
} from '../../src/features/pipeline/layer.ts'
import { pixelLayer, testCase, tool } from '../case-types.ts'
import type { ToolCase } from '../case-types.ts'

export const LAYER_CASES: ToolCase[] = [
  testCase('pixel-layer-defaults', [pixelLayer('overlay')]),
  testCase('pixel-layer-opacity-30', [pixelLayer('overlay', { opacity: 30 })]),
  ...LAYER_BLENDS.map((blend) =>
    testCase(`pixel-layer-blend-${blend}`, [
      pixelLayer('overlay', { blend, opacity: 85 }),
    ]),
  ),
  ...LAYER_FITS.map((fit) =>
    testCase(`pixel-layer-fit-${fit}`, [pixelLayer('overlay', { fit })]),
  ),
  ...LAYER_ANCHORS.map((anchor) =>
    testCase(`pixel-layer-anchor-${anchor}`, [
      pixelLayer('overlay', { fit: 'original', scale: 40, anchor }),
    ]),
  ),
  testCase('pixel-layer-scale-50', [
    pixelLayer('overlay', { fit: 'original', scale: 50 }),
  ]),
  testCase('pixel-layer-scale-200', [
    pixelLayer('overlay', { fit: 'original', scale: 200 }),
  ]),
  testCase('pixel-layer-rotation-30', [
    pixelLayer('overlay', { rotation: 30 }),
  ]),
  testCase('pixel-layer-rotation-minus-90', [
    pixelLayer('overlay', { rotation: -90 }),
  ]),
  testCase('pixel-layer-offset', [
    pixelLayer('overlay', { fit: 'original', scale: 60, x: 40, y: -30 }),
  ]),
  testCase('pixel-layer-cut-off-at-the-canvas', [
    pixelLayer('overlay', { fit: 'original', scale: 150, x: 120, y: 90 }),
  ]),
  testCase('pixel-layers-stacked', [
    pixelLayer('overlay', { fit: 'original', scale: 50, anchor: 'northwest' }),
    pixelLayer('mask', { blend: 'multiply', opacity: 60 }),
  ]),
  testCase('pixel-layer-hidden', [pixelLayer('overlay', {}, false)]),
  testCase('pixel-layer-then-blur-blurs-both', [
    pixelLayer('overlay', { fit: 'original', scale: 60 }),
    tool('blur', { sigma: 4 }),
  ]),
  testCase('blur-then-pixel-layer-leaves-the-pixel-layer-sharp', [
    tool('blur', { sigma: 4 }),
    pixelLayer('overlay', { fit: 'original', scale: 60 }),
  ]),
  testCase('tool-switched-off', [tool('negate', {}, { enabled: false })]),
  testCase('tools-in-order-resize-then-rotate', [
    tool('resize', { width: 160 }),
    tool('rotate', { angle: 90 }),
  ]),
  testCase('tools-in-order-rotate-then-resize', [
    tool('rotate', { angle: 90 }),
    tool('resize', { width: 160 }),
  ]),
  testCase('everything-together', [
    tool('scale', { percent: 80 }),
    pixelLayer('overlay', { blend: 'screen', opacity: 70, rotation: 15 }),
    tool(
      'modulate',
      { saturation: 1.6 },
      { blend: { mode: 'normal', opacity: 60 } },
    ),
    tool('opacity', { percent: 90 }),
  ]),
]
