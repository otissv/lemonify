// @vitest-environment node
import { expect, it, vi } from 'vitest'

import { countPage } from './count-page.ts'
import { PAGE_ROUTE } from './page-route-name.ts'

const PAGE = new Request('http://localhost/library')
const answer = (status: number) => ({
  response: new Response(null, { status }),
})

it('counts a page with its status, and gives its answer', async () => {
  const count = vi.fn(async () => {})
  const page = answer(200)
  expect(await countPage(PAGE, count, async () => page)).toBe(page)
  expect(count).toHaveBeenCalledWith({
    method: 'GET',
    route: PAGE_ROUTE,
    status: 200,
    ms: expect.any(Number),
  })
})

it('counts a page that could not be made as an error, and says why it could not', async () => {
  const count = vi.fn(async () => {})
  const broken = new Error('It broke.')
  await expect(
    countPage(PAGE, count, () => Promise.reject(broken)),
  ).rejects.toBe(broken)
  expect(count).toHaveBeenCalledWith(expect.objectContaining({ status: 500 }))
})

it('says why the page could not be made, not why it could not be counted', async () => {
  const broken = new Error('It broke.')
  const count = () => Promise.reject(new Error('Nothing to count with.'))
  await expect(
    countPage(PAGE, count, () => Promise.reject(broken)),
  ).rejects.toBe(broken)
})

it('counts an answer that is thrown, such as a redirect, by its status', async () => {
  const count = vi.fn(async () => {})
  const redirect = new Response(null, { status: 307 })
  await expect(
    countPage(PAGE, count, () => Promise.reject(redirect)),
  ).rejects.toBe(redirect)
  expect(count).toHaveBeenCalledWith(expect.objectContaining({ status: 307 }))
})

it.each(['/api/v1/documents', '/health', '/metrics'])(
  'leaves %s to those that count it',
  async (path) => {
    const count = vi.fn(async () => {})
    const request = new Request(`http://localhost${path}`)
    await countPage(request, count, async () => answer(200))
    expect(count).not.toHaveBeenCalled()
  },
)
