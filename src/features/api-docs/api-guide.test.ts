import { describe, expect, it } from 'vitest'

import {
  API_GUIDE,
  errorCodeRows,
  guideMarkdown,
} from '@/features/api-docs/api-guide'
import { ERROR_CODES } from '@/features/api/error-codes'

describe('the guide to the API', () => {
  it('says how to sign in, page, try again and handle each error', () => {
    expect(API_GUIDE.map(({ id }) => id)).toEqual(
      expect.arrayContaining(['signing-in', 'pages', 'retrying', 'errors']),
    )
    const markdown = guideMarkdown()
    for (const code of Object.keys(ERROR_CODES)) {
      expect(markdown).toContain(`\`${code}\``)
    }
  })

  it('names each section once, for the page’s address', () => {
    const ids = API_GUIDE.map(({ id }) => id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('has every code by its status', () => {
    const rows = errorCodeRows()
    expect(rows).toHaveLength(Object.keys(ERROR_CODES).length)
    const statuses = rows.map(({ status }) => status)
    expect(statuses).toEqual([...statuses].sort((a, b) => a - b))
  })

  it('closes every piece of code it opens', () => {
    for (const { blocks } of API_GUIDE) {
      for (const block of blocks) {
        const texts =
          block.kind === 'text'
            ? [block.text]
            : block.kind === 'list'
              ? block.items
              : []
        for (const text of texts) expect(text.split('`').length % 2).toBe(1)
      }
    }
  })
})
