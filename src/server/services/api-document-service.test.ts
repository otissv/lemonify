// @vitest-environment node
import { describe, expect, it, vi } from 'vitest'

import { ApiDocumentService } from './api-document-service.ts'

const DOCUMENT = { openapi: '3.1.1', info: { title: 'Lemonify', version: '1' } }

describe('ApiDocumentService', () => {
  it('works the document out once, when it is first asked for', async () => {
    const describe = vi.fn(async () => DOCUMENT)
    const service = new ApiDocumentService(describe)
    expect(describe).not.toHaveBeenCalled()
    expect(await Promise.all([service.document(), service.document()])).toEqual(
      [DOCUMENT, DOCUMENT],
    )
    expect(describe).toHaveBeenCalledTimes(1)
  })

  it('tries again after it failed', async () => {
    const describe = vi.fn(async () => DOCUMENT)
    describe.mockRejectedValueOnce(new Error('no memory'))
    const service = new ApiDocumentService(describe)
    await expect(service.document()).rejects.toThrow('no memory')
    expect(await service.document()).toEqual(DOCUMENT)
  })
})
