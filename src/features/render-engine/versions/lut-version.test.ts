import { describe, expect, it } from 'vitest'

import { identityLut } from '@/features/luts/lut'
import { LutInput } from '@/features/luts/lut-lookup'
import type { BrowserStep } from '@/features/pipeline/plan/browser-plan'
import type { PlanEngineStep } from '@/features/pipeline/plan/plan-steps'
import type { StepBlend } from '@/features/pipeline/step-blend'
import type { DrawContext } from '@/features/render-engine/browser-version'
import { RenderProgram } from '@/features/render-engine/programs'
import { RenderNodeKind } from '@/features/render-engine/render-graph'
import type { RenderNode } from '@/features/render-engine/render-graph'
import { RenderPlanError } from '@/features/render-engine/render-engine-errors'
import { recordingPicture } from '@/features/render-engine/testing/recording-picture'
import { LUT_VERSION } from '@/features/render-engine/versions/lut-version'

const AREA = { left: 0, top: 0, width: 8, height: 8 }
const SIZE = { width: 64, height: 48 }

function lutStep(blend?: StepBlend): PlanEngineStep {
  return {
    kind: 'lut',
    lut: '/api/v1/luts/one/file',
    input: LutInput.Srgb,
    ...(blend === undefined ? {} : { blend }),
  }
}

function draw(step: PlanEngineStep, level = 0): ReadonlyArray<RenderNode> {
  const asked = (at: number) => recordingPicture(`before@${at}`, SIZE)
  const context: DrawContext = {
    level,
    image: () => {
      throw new Error('No image is read.')
    },
    maskImage: () => {
      throw new Error('No mask image is read.')
    },
    lut: () => identityLut(3),
    picture: () => {
      throw new Error('No picture is drawn.')
    },
    before: asked,
  }
  const browserStep: BrowserStep = { stepId: 'lut', step, version: LUT_VERSION }
  return LUT_VERSION.draw(browserStep, asked(level), context).region(AREA).nodes
}

function programs(nodes: ReadonlyArray<RenderNode>): string[] {
  const found: string[] = []
  for (const node of nodes)
    if (node.kind === RenderNodeKind.Pass) found.push(node.program)
  return found
}

describe('the browser version of a LUT step', () => {
  it('draws LUT steps only', () => {
    expect(LUT_VERSION.accepts?.(lutStep())).toBe(true)
    expect(LUT_VERSION.accepts?.({ kind: 'replace' } as PlanEngineStep)).toBe(
      false,
    )
    expect(() => draw({ kind: 'replace' } as PlanEngineStep)).toThrow(
      RenderPlanError,
    )
  })

  it('looks the picture up, and blends over it only for a blend that changes something', () => {
    expect(programs(draw(lutStep()))).toEqual([RenderProgram.Lut])
    expect(programs(draw(lutStep({ mode: 'normal', opacity: 100 })))).toEqual([
      RenderProgram.Lut,
    ])
    expect(programs(draw(lutStep({ mode: 'normal', opacity: 40 })))).toEqual([
      RenderProgram.Lut,
      RenderProgram.Composite,
    ])
  })
})
