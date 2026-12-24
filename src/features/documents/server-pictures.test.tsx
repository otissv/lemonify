import { act, renderHook, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { PreviewStatus } from '@/features/documents/document-render'
import {
  ServerPictureKind,
  forgetServerPictures,
  madeByJob,
  madeResultsChanged,
  serverPictureKey,
  settled,
  useKeptMade,
  useServerMade,
  usedPictureChanged,
} from '@/features/documents/server-pictures'
import { waitForJob } from '@/features/jobs/follow-job'
import type { JobView } from '@/features/jobs/job-view'
import { JobKind, JobState } from '@/server/jobs/job-types'
import { queryWrapper } from '@/test/query-wrapper'

vi.mock('@/features/jobs/follow-job', () => ({ waitForJob: vi.fn() }))

const DELAY_MS = 20
const KEY = serverPictureKey(ServerPictureKind.Thumbnails, 'doc')

const make = vi.fn<(of: string) => Promise<string>>()

interface Wanted {
  of: string
  enabled?: boolean
}

function useKept({ of, enabled = true }: Wanted) {
  useKeptMade(
    {
      queryKey: KEY,
      queryFn: async ({ signal }) => {
        await settled(DELAY_MS, signal)
        return make(of)
      },
    },
    { enabled, madeOf: of },
  )
  return useServerMade<string>(ServerPictureKind.Thumbnails, 'doc')
}

function kept(tab = queryWrapper()) {
  const initialProps: Wanted = { of: 'one' }
  const shown = renderHook(useKept, { ...tab, initialProps })
  return { ...shown, client: tab.client }
}

beforeEach(() => {
  vi.resetAllMocks()
  make.mockImplementation(async (of) => `picture of ${of}`)
})

describe('what the server makes, kept up to date', () => {
  it('is asked for once when it is first shown', async () => {
    const { result } = kept()
    expect(result.current.status).toBe(PreviewStatus.Rendering)

    await waitFor(() => expect(result.current.data).toBe('picture of one'))

    expect(result.current.status).toBe(PreviewStatus.Ready)
    expect(make).toHaveBeenCalledTimes(1)
  })

  it('is asked for once after a burst of changes, and the last picture stays meanwhile', async () => {
    const { result, rerender } = kept()
    await waitFor(() => expect(result.current.data).toBe('picture of one'))

    rerender({ of: 'two' })
    rerender({ of: 'three' })
    await waitFor(() =>
      expect(result.current).toMatchObject({
        data: 'picture of one',
        status: PreviewStatus.Rendering,
      }),
    )

    await waitFor(() => expect(result.current.data).toBe('picture of three'))
    expect(make.mock.calls).toEqual([['one'], ['three']])
  })

  it('takes no notice of an answer that a change came after', async () => {
    const answers = new Map<string, (picture: string) => void>()
    make.mockImplementation(
      (of) => new Promise((resolve) => answers.set(of, resolve)),
    )
    const { result, rerender } = kept()
    await waitFor(() => expect(answers.has('one')).toBe(true))

    rerender({ of: 'two' })
    await waitFor(() => expect(answers.has('two')).toBe(true))
    answers.get('two')?.('new')
    await waitFor(() => expect(result.current.data).toBe('new'))
    answers.get('one')?.('old')
    await settled(DELAY_MS, new AbortController().signal)

    expect(result.current.data).toBe('new')
  })

  it('keeps the last picture and says why when the next fails, without trying twice', async () => {
    const { result, rerender } = kept()
    await waitFor(() => expect(result.current.data).toBe('picture of one'))
    make.mockRejectedValue(new Error('The image is damaged.'))

    rerender({ of: 'two' })

    await waitFor(() =>
      expect(result.current).toEqual({
        data: 'picture of one',
        status: PreviewStatus.Failed,
        error: 'The image is damaged.',
      }),
    )
    expect(make).toHaveBeenCalledTimes(2)
  })

  it('is not asked for while it is not wanted, nor once the page has closed', async () => {
    const { rerender, unmount } = kept()
    rerender({ of: 'one', enabled: false })
    await settled(DELAY_MS * 2, new AbortController().signal)
    expect(make).not.toHaveBeenCalled()

    rerender({ of: 'one', enabled: true })
    unmount()
    await settled(DELAY_MS * 2, new AbortController().signal)
    expect(make).not.toHaveBeenCalled()
  })

  it('is asked for again when something its layers use changed, or a result it may show was made', async () => {
    const { result, client } = kept()
    await waitFor(() => expect(result.current.data).toBeDefined())

    usedPictureChanged(client, 'another')
    usedPictureChanged(client, 'doc')
    await waitFor(() => expect(make).toHaveBeenCalledTimes(2))
    await waitFor(() => expect(result.current.status).toBe(PreviewStatus.Ready))

    madeResultsChanged(client)
    await waitFor(() => expect(make).toHaveBeenCalledTimes(3))
  })

  it('is asked for again when the change came while the first was being made', async () => {
    const { result, client } = kept()
    let first: (picture: string) => void = () => undefined
    make.mockImplementationOnce(
      () => new Promise((resolve) => (first = resolve)),
    )
    await waitFor(() => expect(make).toHaveBeenCalledTimes(1))

    usedPictureChanged(client, 'doc')
    first('made before the change')

    await waitFor(() => expect(result.current.data).toBe('picture of one'))
    expect(make).toHaveBeenCalledTimes(2)
  })

  it('is dropped with its document', () => {
    const { client } = queryWrapper()
    client.setQueryData(KEY, 'a')
    client.setQueryData(serverPictureKey(ServerPictureKind.Tiles, 'b'), 'b')

    forgetServerPictures(client, 'doc')

    expect(client.getQueryData(KEY)).toBeUndefined()
    expect(
      client.getQueryData(serverPictureKey(ServerPictureKind.Tiles, 'b')),
    ).toBe('b')
  })
})

describe('reading what the server made', () => {
  function read(tab = queryWrapper()) {
    const drawn = vi.fn()
    const shown = renderHook(() => {
      drawn()
      return useServerMade<string>(ServerPictureKind.Thumbnails, 'doc')
    }, tab)
    return { ...shown, client: tab.client, drawn }
  }

  it('asks for nothing, adds nothing to what the tab holds and reports nothing wrong', () => {
    const reported = vi.spyOn(console, 'error').mockReturnValue(undefined)

    const { result, client } = read()

    expect(result.current).toEqual({
      data: undefined,
      status: PreviewStatus.Rendering,
      error: undefined,
    })
    expect(client.getQueryCache().getAll()).toEqual([])
    expect(reported).not.toHaveBeenCalled()
    reported.mockRestore()
  })

  it('shows each new picture, and is not drawn again for one of something else', async () => {
    const { result, client, drawn } = read()
    act(() => {
      client.setQueryData(KEY, 'first')
    })
    await waitFor(() => expect(result.current.data).toBe('first'))
    drawn.mockClear()

    act(() => {
      client.setQueryData(
        serverPictureKey(ServerPictureKind.Thumbnails, 'other'),
        'another',
      )
      client.setQueryData(serverPictureKey(ServerPictureKind.Tiles, 'doc'), 't')
    })
    await settled(DELAY_MS, new AbortController().signal)
    expect(drawn).not.toHaveBeenCalled()

    act(() => forgetServerPictures(client, 'doc'))
    await waitFor(() => expect(result.current.data).toBeUndefined())
  })

  it('finds a picture however long ago it was made, as nothing else says it is still shown', () => {
    const { client } = queryWrapper()
    client.setQueryData(KEY, 'a')

    expect(client.getQueryCache().find({ queryKey: KEY })?.gcTime).toBe(
      Infinity,
    )
  })
})

describe('waiting for the job that makes a picture', () => {
  const QUEUED: JobView = {
    id: 'job-1',
    kind: JobKind.Preview,
    state: JobState.Waiting,
    progress: 0,
    ranOnCpu: false,
    result: null,
    error: null,
    documentId: 'doc',
    workflowRunId: null,
    createdAt: '2026-12-01T00:00:00.000Z',
    startedAt: null,
    finishedAt: null,
  }

  it('goes on after a job that was replaced, until something else is asked for', async () => {
    vi.mocked(waitForJob).mockResolvedValue({
      ...QUEUED,
      state: JobState.Cancelled,
    })
    const replaced = new AbortController()
    const ended = vi.fn()

    const waiting = madeByJob(async () => QUEUED, replaced.signal)
    waiting.catch(ended)
    await settled(DELAY_MS, new AbortController().signal)
    expect(ended).not.toHaveBeenCalled()
    replaced.abort()

    await expect(waiting).rejects.toBe(replaced.signal.reason)
  })

  it('fails with the reason the job gives', async () => {
    vi.mocked(waitForJob).mockResolvedValue({
      ...QUEUED,
      state: JobState.Failed,
      error: 'No memory.',
    })

    await expect(
      madeByJob(async () => QUEUED, new AbortController().signal),
    ).rejects.toThrow('No memory.')
  })
})
