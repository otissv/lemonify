import { describe, expect, it } from 'vitest'

import { menuPageOf } from '@/features/app/menu-page'
import { Page } from '@/features/keybindings/actions'

describe('menuPageOf', () => {
  it('reads the document open on its page', () => {
    expect(menuPageOf('/documents/abc')).toEqual({
      page: Page.Document,
      documentId: 'abc',
    })
  })

  it('reads the workflow open on its page', () => {
    expect(menuPageOf('/workflows/w%201')).toEqual({
      page: Page.Workflow,
      workflowId: 'w 1',
    })
  })

  it('names the library and LUTs pages', () => {
    expect(menuPageOf('/library')).toEqual({ page: Page.Library })
    expect(menuPageOf('/luts')).toEqual({ page: Page.Luts })
  })

  it('treats any other page as home', () => {
    expect(menuPageOf('/')).toEqual({ page: Page.Home })
    expect(menuPageOf('/documents/')).toEqual({ page: Page.Home })
  })
})
