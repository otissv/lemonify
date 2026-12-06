import { describe, expect, it } from 'vitest'

import { REVEAL_ALL } from '../../../src/features/masks/mask.ts'
import { createPixelLayerStep } from '../../../src/features/pipeline/layer-kinds.ts'
import {
  createMaskLayerStep,
  createSharpStep,
} from '../../../src/features/pipeline/pipeline.ts'
import {
  maskFlagsChange,
  transferChange,
  transferSource,
} from './step-mask-flags.ts'

const NONE = { noMask: false }
const LEFT = { density: 100, steps: [{ op: 'invert' as const }] }

describe('the mask flags of document step set (masks decisions 3, 5 and 7)', () => {
  it('gives nothing when no mask flag is given', () => {
    expect(maskFlagsChange(createSharpStep('blur', {}), NONE)).toBeUndefined()
  })

  it("sets a step's own mask, keeping whether it was on and pinned", () => {
    const blur = createSharpStep('blur', {})
    const pinned = {
      ...createPixelLayerStep(),
      mask: { ...REVEAL_ALL, enabled: false, pinned: true },
    }

    expect(maskFlagsChange(blur, { ...NONE, mask: LEFT })).toEqual({
      type: 'set-mask',
      stepId: blur.id,
      mask: { ...LEFT, enabled: true, pinned: false },
    })
    expect(maskFlagsChange(pinned, { ...NONE, mask: LEFT })).toEqual({
      type: 'set-mask',
      stepId: pinned.id,
      mask: { ...LEFT, enabled: false, pinned: true },
    })
  })

  it('switches and pins a mask with or without a new one, and deletes it', () => {
    const layer = {
      ...createPixelLayerStep(),
      mask: { ...REVEAL_ALL, enabled: true, pinned: false },
    }

    expect(
      maskFlagsChange(layer, { ...NONE, maskEnabled: 'off', maskPinned: 'on' }),
    ).toMatchObject({ mask: { ...REVEAL_ALL, enabled: false, pinned: true } })
    expect(
      maskFlagsChange(layer, { ...NONE, mask: LEFT, maskPinned: 'on' }),
    ).toMatchObject({ mask: { ...LEFT, enabled: true, pinned: true } })
    expect(maskFlagsChange(layer, { noMask: true })).toEqual({
      type: 'set-mask',
      stepId: layer.id,
      mask: null,
    })
  })

  it("sets a mask layer's mask, which has no switch or pin of its own", () => {
    const maskLayer = createMaskLayerStep(REVEAL_ALL)

    expect(maskFlagsChange(maskLayer, { ...NONE, mask: LEFT })).toEqual({
      type: 'set-mask',
      stepId: maskLayer.id,
      mask: { ...LEFT, enabled: true, pinned: false },
    })
    expect(() =>
      maskFlagsChange(maskLayer, { ...NONE, maskPinned: 'on' }),
    ).toThrow(/mask layer/)
    expect(() => maskFlagsChange(maskLayer, { noMask: true })).toThrow(
      /mask layer/,
    )
  })

  it('refuses a switch on a step with no mask, and --no-mask with another mask flag', () => {
    const blur = createSharpStep('blur', {})

    expect(() => maskFlagsChange(blur, { ...NONE, maskPinned: 'on' })).toThrow(
      /has no mask/,
    )
    expect(() => maskFlagsChange(blur, { noMask: true, mask: LEFT })).toThrow(
      /--no-mask/,
    )
  })

  it("applies a pixel layer's mask with a stroke of its own, on its own", () => {
    const layer = {
      ...createPixelLayerStep(),
      mask: { ...REVEAL_ALL, enabled: true, pinned: false },
    }

    expect(maskFlagsChange(layer, { ...NONE, applyMask: true })).toEqual({
      type: 'apply-mask',
      stepId: layer.id,
      strokeId: expect.stringMatching(/^[0-9a-f-]{36}$/),
    })
    expect(() =>
      maskFlagsChange(layer, { ...NONE, applyMask: true, maskPinned: 'on' }),
    ).toThrow(/--apply-mask/)
  })

  it("makes a pixel layer's mask from its selection, revealing or hiding it, on its own", () => {
    const layer = createPixelLayerStep()

    expect(
      maskFlagsChange(layer, { ...NONE, maskFromSelection: 'reveal' }),
    ).toEqual({ type: 'mask-from-selection', stepId: layer.id, hide: false })
    expect(
      maskFlagsChange(layer, { ...NONE, maskFromSelection: 'hide' }),
    ).toEqual({ type: 'mask-from-selection', stepId: layer.id, hide: true })
    expect(() =>
      maskFlagsChange(layer, {
        ...NONE,
        maskFromSelection: 'hide',
        mask: REVEAL_ALL,
      }),
    ).toThrow(/--mask-from-selection/)
  })

  it('takes a mask from another step, copied or moved, and not both at once', () => {
    const mask = { ...REVEAL_ALL, enabled: true, pinned: false }

    expect(transferSource('from', undefined)).toEqual({
      stepId: 'from',
      move: false,
    })
    expect(transferChange({ stepId: 'from', move: true }, 'to', mask)).toEqual({
      type: 'set-masks',
      masks: [
        { stepId: 'to', mask },
        { stepId: 'from', mask: null },
      ],
    })
    expect(transferChange({ stepId: 'from', move: false }, 'to', mask)).toEqual(
      {
        type: 'set-masks',
        masks: [{ stepId: 'to', mask }],
      },
    )
    expect(transferSource(undefined, undefined)).toBeUndefined()
    expect(() => transferSource('a', 'b')).toThrow(/not both/)
  })
})
