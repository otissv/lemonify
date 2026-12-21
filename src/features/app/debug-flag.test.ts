import { describe, expect, it } from 'vitest'

import { debugFromSearch } from '@/features/app/debug-flag'

describe('debugFromSearch', () => {
  it('turns debugging on for debug=true and off for debug=false', () => {
    expect(debugFromSearch('?debug=true')).toBe(true)
    expect(debugFromSearch('?debug=false')).toBe(false)
  })

  it('finds the flag among other parts of the address', () => {
    expect(debugFromSearch('?tab=runs&debug=true')).toBe(true)
  })

  it('leaves debugging as it is when the address does not say, or says something else', () => {
    expect(debugFromSearch('')).toBeUndefined()
    expect(debugFromSearch('?tab=runs')).toBeUndefined()
    expect(debugFromSearch('?debug=yes')).toBeUndefined()
    expect(debugFromSearch('?debug=')).toBeUndefined()
  })
})
