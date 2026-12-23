import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { uploadSource } from '@/features/documents/upload-source'
import { TAB_HEADER } from '@/features/realtime/realtime-events'
import { TAB_ID } from '@/features/realtime/tab-id'

const SOURCE = {
  id: 's1',
  fileName: 'my cat.png',
  mediaType: 'image/png',
  bytes: 4,
  width: 2,
  height: 2,
}

type Handler = ((event: ProgressEvent) => void) | null

/** Stands in for the browser's XMLHttpRequest; the test plays the server. */
class FakeRequest {
  static last: FakeRequest | undefined
  method = ''
  url = ''
  headers: Record<string, string> = {}
  body: unknown
  status = 0
  responseText = ''
  readonly upload: { onprogress: Handler } = { onprogress: null }
  onload: Handler = null
  onerror: Handler = null
  onabort: Handler = null

  constructor() {
    FakeRequest.last = this
  }

  open(method: string, url: string): void {
    this.method = method
    this.url = url
  }

  setRequestHeader(name: string, value: string): void {
    this.headers[name] = value
  }

  send(body: unknown): void {
    this.body = body
  }

  sent(loaded: number, total: number): void {
    this.upload.onprogress?.(
      new ProgressEvent('progress', { lengthComputable: true, loaded, total }),
    )
  }

  answer(status: number, body: string): void {
    this.status = status
    this.responseText = body
    this.onload?.(new ProgressEvent('load'))
  }

  fail(): void {
    this.onerror?.(new ProgressEvent('error'))
  }
}

function request(): FakeRequest {
  const found = FakeRequest.last
  if (found === undefined) throw new Error('Nothing was sent.')
  return found
}

beforeEach(() => {
  FakeRequest.last = undefined
  vi.stubGlobal('XMLHttpRequest', FakeRequest)
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('uploadSource', () => {
  it('sends the bytes with the type and the encoded name, says how far it got, and returns the source', async () => {
    const file = new File(['abcd'], 'my cat.png', { type: 'image/png' })
    const progress = vi.fn()

    const uploaded = uploadSource(file, progress)
    const sent = request()
    sent.sent(2, 4)
    sent.sent(4, 4)
    sent.answer(201, JSON.stringify(SOURCE))

    expect(await uploaded).toEqual(SOURCE)
    expect(sent).toMatchObject({
      method: 'POST',
      url: '/api/v1/images',
      headers: {
        'Content-Type': 'image/png',
        'X-File-Name': 'my%20cat.png',
        [TAB_HEADER]: TAB_ID,
      },
      body: file,
    })
    expect(progress.mock.calls).toEqual([
      [{ loaded: 2, total: 4 }],
      [{ loaded: 4, total: 4 }],
    ])
  })

  it('shows the reason the server gave when it refuses the image', async () => {
    const uploaded = uploadSource(
      new File(['x'], 'a.txt', { type: 'text/plain' }),
    )
    request().answer(
      422,
      JSON.stringify({
        code: 'unsupported_image',
        error: 'Use one of: image/png.',
      }),
    )
    await expect(uploaded).rejects.toThrow('Use one of: image/png.')
  })

  it('says the image could not be uploaded when the answer cannot be read or the connection fails', async () => {
    const garbled = uploadSource(
      new File(['x'], 'a.png', { type: 'image/png' }),
    )
    request().answer(502, '<html>Bad gateway</html>')
    await expect(garbled).rejects.toThrow('The image could not be uploaded.')

    const offline = uploadSource(
      new File(['x'], 'a.png', { type: 'image/png' }),
    )
    request().fail()
    await expect(offline).rejects.toThrow('The image could not be uploaded.')
  })
})
