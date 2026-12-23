import { describe, expect, it, vi } from 'vitest'

import { encodeLut, identityLut, LutFileError } from '@/features/luts/lut'
import { LutLoader } from '@/features/luts/lut-loader'

const PATH = '/api/v1/luts/one/file'

function answer(): Promise<Response> {
  return Promise.resolve(
    new Response(new Uint8Array(encodeLut(identityLut(3)))),
  )
}

const signal = new AbortController().signal

describe('reading the LUTs the browser draws with', () => {
  it('reads and decodes a LUT once for every drawing that wants it', async () => {
    const fetched = vi.fn(answer)
    const loader = new LutLoader(fetched)

    const [first, second] = await Promise.all([
      loader.lut(PATH, signal),
      loader.lut(PATH, signal),
    ])

    expect(first).toEqual(identityLut(3))
    expect(second).toBe(first)
    expect(fetched).toHaveBeenCalledTimes(1)
  })

  it('says the LUT could not be read, and reads it again when asked again', async () => {
    const fetched = vi
      .fn(answer)
      .mockResolvedValueOnce(new Response('', { status: 404 }))
    const loader = new LutLoader(fetched)

    await expect(loader.lut(PATH, signal)).rejects.toThrow(LutFileError)
    await expect(loader.lut(PATH, signal)).resolves.toEqual(identityLut(3))
  })

  it('keeps only the LUTs read most recently', async () => {
    const fetched = vi.fn(answer)
    const loader = new LutLoader(fetched, 1)

    await loader.lut('/a', signal)
    await loader.lut('/b', signal)
    await loader.lut('/a', signal)

    expect(fetched).toHaveBeenCalledTimes(3)
  })

  it('reads nothing for a caller that no longer wants it', async () => {
    const fetched = vi.fn(answer)
    const controller = new AbortController()
    controller.abort(new Error('gone'))

    await expect(
      new LutLoader(fetched).lut(PATH, controller.signal),
    ).rejects.toThrow('gone')
    expect(fetched).not.toHaveBeenCalled()
  })
})
