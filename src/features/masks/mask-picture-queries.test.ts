import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createQueryClient } from '@/features/app/query-client'
import {
  maskViewImage,
  selectionOutlineImage,
} from '@/features/masks/mask-client'
import {
  maskViewQuery,
  selectionOutlineQuery,
} from '@/features/masks/mask-picture-queries'
import type { DrawnMask, MaskViewRequest } from '@/features/masks/mask-requests'
import { baseLayer } from '@/test/document-fixtures'

vi.mock('@/features/masks/mask-client', () => ({
  maskViewImage: vi.fn(),
  selectionOutlineImage: vi.fn(),
}))

const LAYER = baseLayer('image')
const CLIP: MaskViewRequest['clip'] = [
  [0, 0],
  [2, 0],
  [2, 1],
  [0, 1],
]
const DRAWN: DrawnMask = {
  box: { left: 0, top: 0, right: 2, bottom: 1 },
  scale: 1,
  width: 2,
  height: 1,
  png: btoa('png'),
}
const close = vi.fn()

function view(step = LAYER) {
  return maskViewQuery(
    {
      documentId: 'doc',
      stepId: step.id,
      of: 'mask',
      clip: CLIP,
      longestSide: 100,
    },
    step,
  )
}

beforeEach(() => {
  vi.mocked(maskViewImage).mockResolvedValue(DRAWN)
  vi.stubGlobal(
    'createImageBitmap',
    vi.fn(async () => ({ width: 2, height: 1, close })),
  )
})

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  vi.resetAllMocks()
})

describe('the pictures of masks only the server draws', () => {
  it('are read back as greys, closing the picture they came in', async () => {
    const context = {
      drawImage: vi.fn(),
      getImageData: () => ({
        data: new Uint8ClampedArray([7, 7, 7, 255, 9, 9, 9, 255]),
      }),
    }
    const getContext = vi.fn(() => context)
    vi.spyOn(document, 'createElement').mockReturnValue(
      Object.assign(document.createElement('canvas'), { getContext }),
    )

    const made = await createQueryClient().fetchQuery(view())

    expect(made).toMatchObject({ box: DRAWN.box, width: 2, height: 1 })
    expect([...made.greys]).toEqual([7, 9])
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('are not asked for twice when they cannot be drawn', async () => {
    vi.mocked(maskViewImage).mockRejectedValue(new Error('No such image.'))

    await expect(createQueryClient().fetchQuery(view())).rejects.toThrow(
      'No such image.',
    )
    expect(maskViewImage).toHaveBeenCalledTimes(1)
  })

  it('are of the mask as it is, so a changed one is asked for again', () => {
    const changed = { ...LAYER, enabled: !LAYER.enabled }
    expect(view(changed).queryKey).not.toEqual(view().queryKey)
  })

  it('are the edge of a selection too', async () => {
    vi.mocked(selectionOutlineImage).mockResolvedValue(DRAWN)
    const ask = { selection: { steps: [] }, clip: CLIP, longestSide: 100 }

    expect(
      await createQueryClient().fetchQuery(selectionOutlineQuery(ask)),
    ).toEqual(DRAWN)
    expect(selectionOutlineImage).toHaveBeenCalledWith(ask)
  })
})
