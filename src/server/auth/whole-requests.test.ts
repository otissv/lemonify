// @vitest-environment node
import { describe, expect, it } from 'vitest'

import { withWholeRequests } from './whole-requests.ts'

const SITE = 'http://localhost:3000'
const SIGNED = 'client_id=a&ba_param=x&ba_param=y&sig=s'
const WHOLE = `/approve-agent?${new URLSearchParams({ request: SIGNED })}`

describe('withWholeRequests', () => {
  it('keeps a request whole where a browser is sent on', async () => {
    const response = await withWholeRequests(
      new Response(null, {
        status: 302,
        headers: { location: `/approve-agent?${SIGNED}` },
      }),
      SITE,
    )
    expect(response.status).toBe(302)
    expect(response.headers.get('location')).toBe(WHOLE)
  })

  it('keeps it whole where a page is told to go on, with every cookie', async () => {
    const headers = new Headers()
    headers.append('set-cookie', 'one=1')
    headers.append('set-cookie', 'two=2')
    const response = await withWholeRequests(
      Response.json(
        { redirect: true, url: `${SITE}/approve-agent?${SIGNED}`, user: 'ann' },
        { headers },
      ),
      SITE,
    )
    expect(await response.json()).toEqual({
      redirect: true,
      url: WHOLE,
      user: 'ann',
    })
    expect(response.headers.getSetCookie()).toEqual(['one=1', 'two=2'])
  })

  it('keeps it whole in both when an answer says where to go twice', async () => {
    const response = await withWholeRequests(
      Response.json(
        { redirect: true, url: `/approve-agent?${SIGNED}` },
        { headers: { location: WHOLE } },
      ),
      SITE,
    )
    expect(response.headers.get('location')).toBe(WHOLE)
    expect(await response.json()).toEqual({ redirect: true, url: WHOLE })
  })

  it('leaves every other answer as it was', async () => {
    for (const body of [null, { user: 'ann' }, { redirect: false }]) {
      const response = Response.json(body)
      expect(await withWholeRequests(response, SITE)).toBe(response)
      expect(await response.json()).toEqual(body)
    }
    const failed = Response.json({ redirect: true, url: '/' }, { status: 400 })
    expect(await withWholeRequests(failed, SITE)).toBe(failed)
  })
})
