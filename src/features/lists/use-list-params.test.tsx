// @vitest-environment jsdom
import {
  RouterProvider,
  createMemoryHistory,
  createRootRoute,
  createRoute,
  createRouter,
} from '@tanstack/react-router'
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { listsInAddress } from '@/features/lists/list-params'
import type { ListOptions } from '@/features/lists/list-params'
import { useListParams } from '@/features/lists/use-list-params'
import type { ListControls } from '@/features/lists/use-list-params'

type Sort = 'newest' | 'name'
const IMAGES: ListOptions<readonly [Sort, Sort]> = {
  list: 'images',
  sorts: ['newest', 'name'],
}
const RUNS: ListOptions<readonly [Sort, Sort]> = {
  list: 'runs',
  prefix: 'runs',
  sorts: ['newest', 'name'],
}

let images: ListControls<Sort>
let runs: ListControls<Sort>

function Lists(): null {
  images = useListParams(IMAGES)
  runs = useListParams(RUNS)
  return null
}

async function open(address: string) {
  const root = createRootRoute()
  const page = createRoute({
    getParentRoute: () => root,
    path: '/',
    component: Lists,
    validateSearch: listsInAddress(IMAGES, RUNS),
  })
  const router = createRouter({
    routeTree: root.addChildren([page]),
    history: createMemoryHistory({ initialEntries: [address] }),
  })
  render(<RouterProvider router={router as never} />)
  await waitFor(() => expect(router.state.status).toBe('idle'))
  return { address: () => router.state.location.search as object }
}

beforeEach(() => {
  localStorage.clear()
})

afterEach(cleanup)

describe('useListParams', () => {
  it('starts with the first order and nothing in the address', async () => {
    const page = await open('/')
    expect(images.params).toEqual({ sort: 'newest' })
    expect(page.address()).toEqual({})
  })

  it('puts a search and an order in the address and keeps them for the next visit', async () => {
    const page = await open('/')
    await act(async () => images.setSearch('cat'))
    await act(async () => images.setSort('name'))
    expect(page.address()).toEqual({ q: 'cat', sort: 'name' })
    cleanup()
    const later = await open('/')
    await waitFor(() =>
      expect(later.address()).toEqual({ q: 'cat', sort: 'name' }),
    )
    expect(images.params).toEqual({ q: 'cat', sort: 'name' })
  })

  it('uses the address first, and opening a link saves nothing', async () => {
    const mine = await open('/')
    await act(async () => images.setSearch('cat'))
    expect(mine.address()).toEqual({ q: 'cat' })
    cleanup()
    await open('/?q=dog')
    expect(images.params.q).toBe('dog')
    cleanup()
    await open('/')
    await waitFor(() => expect(images.params.q).toBe('cat'))
  })

  it('starts from the first page when the search or order changes', async () => {
    const page = await open('/?q=cat&after=c1&select=all')
    await act(async () => images.setSort('name'))
    expect(page.address()).toEqual({ q: 'cat', sort: 'name' })
  })

  it('moves to a page after or before a cursor', async () => {
    const page = await open('/?q=cat')
    await act(async () => images.goTo({ after: 'c1' }))
    expect(page.address()).toEqual({ q: 'cat', after: 'c1' })
    await act(async () => images.goTo({ before: 'c1' }))
    expect(page.address()).toEqual({ q: 'cat', before: 'c1' })
    await act(async () => images.goTo({}))
    expect(page.address()).toEqual({ q: 'cat' })
  })

  it('keeps select all in the address only', async () => {
    const page = await open('/?q=cat')
    await act(async () => images.setSelectAll(true))
    expect(page.address()).toEqual({ q: 'cat', select: 'all' })
    await act(async () => images.goTo({ after: 'c1' }))
    expect(images.params.select).toBe('all')
    expect(localStorage.getItem('lemonify.list.images')).not.toContain('select')
    await act(async () => images.setSelectAll(false))
    expect(images.params.select).toBeUndefined()
  })

  it('keeps two lists on one page apart', async () => {
    const page = await open('/?q=cat')
    await act(async () => runs.setSort('name'))
    expect(page.address()).toEqual({ q: 'cat', 'runs.sort': 'name' })
    expect(images.params.sort).toBe('newest')
  })

  it('leaves the search out once it is empty, and stays that way', async () => {
    const page = await open('/?q=cat')
    await act(async () => images.setSearch(''))
    expect(page.address()).toEqual({})
    expect(images.params).toEqual({ sort: 'newest' })
  })

  it('drops what is not valid, and survives a broken saved value', async () => {
    localStorage.setItem('lemonify.list.images', '{nope')
    const page = await open('/?sort=size&after=&select=some')
    expect(images.params).toEqual({ sort: 'newest' })
    await act(async () => images.setSearch('cat'))
    expect(page.address()).toEqual({ q: 'cat' })
  })
})
