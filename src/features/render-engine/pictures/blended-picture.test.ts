import { describe, expect, it } from 'vitest'

import { LAYER_BLENDS } from '@/features/pipeline/layer'
import { blendedPicture } from '@/features/render-engine/pictures/blended-picture'
import { RenderProgram } from '@/features/render-engine/programs'
import {
  recordedKey,
  recordingPicture,
} from '@/features/render-engine/testing/recording-picture'

const AREA = { left: 2, top: 3, width: 10, height: 6 }

describe('a step’s result blended over the picture as it was', () => {
  it('composites the same region of the result on the picture at its corner, with the blend’s mode and opacity, as the server blends a step', () => {
    const before = recordingPicture('before', { width: 32, height: 24 })
    const after = recordingPicture('after', { width: 32, height: 24 })
    const blended = blendedPicture(before, after, {
      mode: 'multiply',
      opacity: 40,
    })

    expect(blended.drawn).toEqual(before.drawn)
    const region = blended.region(AREA)
    expect(before.asked).toEqual([AREA])
    expect(after.asked).toEqual([AREA])
    expect(region.nodes).toEqual([
      {
        kind: 'pass',
        key: region.drawn.key,
        program: RenderProgram.Composite,
        inputs: [recordedKey('before', AREA), recordedKey('after', AREA)],
        uniforms: [0, 0, 0.4, LAYER_BLENDS.indexOf('multiply')],
        width: 10,
        height: 6,
      },
    ])
  })
})
