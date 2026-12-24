import { MutationObserver, QueryClient } from '@tanstack/react-query'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { uploadSource } from '@/features/documents/upload-source'
import { imagesAskOf } from '@/features/sources/images-ask'
import {
  deleteImagesOptions,
  imageCaptionQuery,
  imageQuery,
  imagesChanged,
  imagesQuery,
  uploadImageOptions,
  writeCaptionOptions,
} from '@/features/sources/images-queries'
import { CaptionAuthor, CaptionState } from '@/features/sources/caption'
import type { CaptionView } from '@/features/sources/caption'
import {
  deleteImages,
  getImageCaption,
  libraryImage,
  listImages,
  lookUpImages,
  searchImages,
  setLibrary,
  writeImageCaption,
} from '@/test/images-client'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)

vi.mock('@/features/documents/upload-source', () => ({ uploadSource: vi.fn() }))

const [CAT, DOG] = [libraryImage('cat'), libraryImage('dog')]
const LIBRARY = imagesQuery({ kind: 'library' })

let client: QueryClient

function heldIds(): string[] | undefined {
  return client.getQueryData(LIBRARY.queryKey)?.items.map(({ id }) => id)
}

beforeEach(() => {
  vi.resetAllMocks()
  setLibrary(CAT, DOG)
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
})

describe('what a search box asks for', () => {
  it('is the library while it is empty, and a search of it otherwise', () => {
    expect(imagesAskOf('  ', { sort: 'name' })).toEqual({
      kind: 'library',
      sort: 'name',
    })
    expect(imagesAskOf(' cat ', {})).toEqual({ kind: 'search', q: 'cat' })
  })

  it('is asked by words alone or by meaning too, as two answers', async () => {
    const all = imagesQuery({ kind: 'search', q: 'cat' })
    const words = imagesQuery({ kind: 'search', q: 'cat', byMeaning: false })
    expect(all.queryKey).not.toEqual(words.queryKey)
    await client.fetchQuery(all)
    await client.fetchQuery(words)
    expect(searchImages.mock.calls.map(([query]) => query.meaning)).toEqual([
      true,
      false,
    ])
  })
})

describe('images by id', () => {
  it('asked for at the same moment go in one request, a missing one as null', async () => {
    const ids = ['dog', 'none', 'cat', 'dog']
    const found = await Promise.all(
      ids.map((id) => client.fetchQuery(imageQuery(id))),
    )
    expect(found).toEqual([DOG, null, CAT, DOG])
    expect(lookUpImages).toHaveBeenCalledExactlyOnceWith(['dog', 'none', 'cat'])
  })

  it('go in several requests when they are more than one takes', async () => {
    await Promise.all(
      Array.from({ length: 150 }, (_, index) =>
        client.fetchQuery(imageQuery(`i${index}`)),
      ),
    )
    expect(lookUpImages.mock.calls.map(([ids]) => ids.length)).toEqual([
      100, 50,
    ])
  })

  it('all fail when the request does, and can be asked for again', async () => {
    lookUpImages.mockRejectedValueOnce(new Error('Offline.'))
    await expect(client.fetchQuery(imageQuery('cat'))).rejects.toThrow(
      'Offline.',
    )
    expect(await client.fetchQuery(imageQuery('cat'))).toEqual(CAT)
  })

  it('that a list held are not asked for again', async () => {
    await client.fetchQuery(LIBRARY)
    expect(await client.fetchQuery(imageQuery('cat'))).toEqual(CAT)
    expect(lookUpImages).not.toHaveBeenCalled()
  })

  it('are asked for again once images were deleted elsewhere', async () => {
    await client.fetchQuery(imageQuery('cat'))
    setLibrary(DOG)
    await imagesChanged(client)
    expect(await client.fetchQuery(imageQuery('cat'))).toBeNull()
  })
})

describe('deleting images', () => {
  function remove(images: Parameters<typeof deleteImages>[0]) {
    return client
      .getMutationCache()
      .build(client, deleteImagesOptions(client))
      .execute(images)
  }

  it('takes those named out of the lists before the server answers', async () => {
    await client.fetchQuery(LIBRARY)
    let answer: () => void = () => undefined
    deleteImages.mockImplementation(
      () =>
        new Promise((resolve) => {
          answer = () => resolve({ deleted: 1, refused: 0, refusals: [] })
        }),
    )
    const removing = remove({ ids: ['cat'] })
    await vi.waitFor(() => expect(deleteImages).toHaveBeenCalled())
    expect(heldIds()).toEqual(['dog'])
    expect(client.getQueryData(LIBRARY.queryKey)?.total).toBe(1)
    answer()
    await removing
    expect(client.getQueryState(LIBRARY.queryKey)?.isInvalidated).toBe(true)
  })

  it('reads the lists again when it is refused, so what was taken out comes back', async () => {
    await client.fetchQuery(LIBRARY)
    deleteImages.mockRejectedValue(new Error('Offline.'))
    await expect(remove({ ids: ['cat'] })).rejects.toThrow('Offline.')
    await client.fetchQuery(LIBRARY)
    expect(heldIds()).toEqual(['cat', 'dog'])
    expect(listImages).toHaveBeenCalledTimes(2)
  })
})

describe('an uploaded image', () => {
  it('is known at once, and the lists are read again', async () => {
    await client.fetchQuery(LIBRARY)
    const fox = libraryImage('fox')
    vi.mocked(uploadSource).mockResolvedValue(fox)
    const file = new File(['fox'], 'fox.png')
    const onProgress = vi.fn()

    await new MutationObserver(client, uploadImageOptions(client)).mutate({
      file,
      onProgress,
    })

    expect(uploadSource).toHaveBeenCalledWith(file, onProgress)
    expect(client.getQueryData(imageQuery('fox').queryKey)).toEqual(fox)
    await vi.waitFor(() =>
      expect(client.getQueryState(LIBRARY.queryKey)?.isInvalidated).toBe(true),
    )
  })
})

describe('writing a caption', () => {
  const REVISION = '2026-01-01T00:00:00.000Z'
  const caption: CaptionView = {
    sourceId: 'cat',
    state: CaptionState.Written,
    text: 'A cat',
    writtenBy: CaptionAuthor.Person,
    revision: REVISION,
  }

  function save(text: string) {
    return client
      .getMutationCache()
      .build(client, writeCaptionOptions(client, 'cat'))
      .execute(text)
  }

  it('is made on the one that was seen, and takes the answer', async () => {
    getImageCaption.mockResolvedValue(caption)
    await client.fetchQuery(imageCaptionQuery('cat'))
    const next = { ...caption, text: 'My cat' }
    writeImageCaption.mockResolvedValue(next)
    await save('My cat')
    expect(writeImageCaption).toHaveBeenCalledWith('cat', {
      revision: REVISION,
      text: 'My cat',
    })
    expect(client.getQueryData(imageCaptionQuery('cat').queryKey)).toEqual(next)
  })

  it('has the one written elsewhere read when it is refused', async () => {
    getImageCaption.mockResolvedValue(caption)
    await client.fetchQuery(imageCaptionQuery('cat'))
    writeImageCaption.mockRejectedValue(new Error('Changed elsewhere.'))
    await expect(save('My cat')).rejects.toThrow('Changed elsewhere.')
    expect(
      client.getQueryState(imageCaptionQuery('cat').queryKey)?.isInvalidated,
    ).toBe(true)
  })
})
