// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'

import type { SourceSummary } from '../../src/features/documents/document.ts'
import type { ImagePage } from '../../src/features/sources/search-match.ts'
import { ValidationError } from '../../src/server/errors.ts'
import { CliUsageError } from './cli.ts'
import { COMMANDS } from './commands/index.ts'
import { dispatch } from './dispatch.ts'
import type { DeletedImages } from '../../src/features/sources/deleted-images.ts'
import { cli, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

afterEach(() => {
  process.exitCode = undefined
})

type Added = { source: { id: string; fileName: string } }
type Users = { users: Array<{ kind: string; id: string; name: string }> }

async function addImage(name: string, colour: string): Promise<string> {
  const { source } = await cli<Added>(
    'source',
    'add',
    await makeImage(name, { width: 8, height: 6 }, colour),
  )
  return source.id
}

describe('the library through the CLI', () => {
  it('says which documents and workflows use an image', async () => {
    const poster = await addImage('poster.png', '#111111')
    const unused = await addImage('unused.png', '#222222')
    const { document } = await cli<{ document: { id: string } }>(
      'document',
      'create',
      poster,
      '--name',
      'Poster',
    )
    const { workflow } = await cli<{ workflow: { id: string } }>(
      'workflow',
      'create',
      'Thumbnails',
      '--sources',
      poster,
    )

    expect(await cli<Users>('source', 'usage', poster)).toEqual({
      users: [
        { kind: 'document', id: document.id, name: 'Poster' },
        { kind: 'workflow', id: workflow.id, name: 'Thumbnails' },
      ],
    })
    expect(await cli<Users>('source', 'usage', unused)).toEqual({ users: [] })
  })

  it('deletes several images, reports each refusal and exits with its code', async () => {
    const used = await addImage('used.png', '#111111')
    const free = await addImage('free.png', '#222222')
    const spare = await addImage('spare.png', '#333333')
    await cli('workflow', 'create', 'Thumbnails', '--sources', used)

    const result = await cli<DeletedImages>(
      'source',
      'delete',
      used,
      free,
      spare,
    )

    expect(result).toEqual({
      deleted: 2,
      refused: 1,
      refusals: [
        {
          id: used,
          fileName: 'used.png',
          because: 'image_in_use',
          reason:
            'This image is used by the workflow "Thumbnails". Remove it from there first.',
        },
      ],
    })
    expect(process.exitCode).toBe(4)
    const { sources } = await cli<{ sources: Array<{ id: string }> }>(
      'source',
      'list',
    )
    expect(sources.map(({ id }) => id)).toEqual([used])
  })

  it('exits with the not-found code for an image that does not exist', async () => {
    const result = await cli<DeletedImages>('source', 'delete', 'nope')

    expect(result.refusals).toMatchObject([
      { id: 'nope', because: 'not_found' },
    ])
    expect(process.exitCode).toBe(3)
  })

  it('exits with success when every image was deleted, also from --job', async () => {
    const free = await addImage('free.png', '#222222')

    expect(
      await cli<DeletedImages>(
        'source',
        'delete',
        '--job',
        JSON.stringify({ ids: [free] }),
      ),
    ).toEqual({ deleted: 1, refused: 0, refusals: [] })
    expect(process.exitCode).toBeUndefined()
  })

  it('lists a page at a time, says how many there are, and shows one', async () => {
    const second = await addImage('img10.png', '#111111')
    const first = await addImage('img2.png', '#222222')
    type Listed = ImagePage & { sources: SourceSummary[] }
    const byName = ['source', 'list', '--sort', 'name', '--limit', '1']
    const page = await cli<Listed>(...byName)
    expect(page.sources.map(({ id }) => id)).toEqual([first])
    expect(page.total).toBe(2)
    const next = await cli<Listed>(...byName, '--after', String(page.next))
    expect(next.sources.map(({ id }) => id)).toEqual([second])
    expect(await cli('source', 'show', first)).toEqual({
      source: page.sources[0],
    })
  })

  it('deletes all, without those left out', async () => {
    const kept = await addImage('kept.png', '#111111')
    await addImage('one.png', '#222222')
    await addImage('two.png', '#333333')
    const wrong = ['source', 'delete', '--all', '--count', '2']
    await expect(cli(...wrong)).rejects.toMatchObject({
      code: 'selection_changed',
    })
    expect(
      await cli<DeletedImages>('source', 'delete', '--all', '--except', kept),
    ).toMatchObject({ deleted: 2, refused: 0 })
    const { sources } = await cli<{ sources: SourceSummary[] }>(
      'source',
      'list',
    )
    expect(sources.map(({ id }) => id)).toEqual([kept])
  })

  it('makes a document of each image, and adds images to a workflow', async () => {
    const cat = await addImage('cat.png', '#111111')
    const dog = await addImage('dog.png', '#222222')
    const { documents } = await cli<{ documents: Array<{ name: string }> }>(
      'document',
      'create-each',
      dog,
      cat,
    )
    expect(documents.map(({ name }) => name)).toEqual(['dog', 'cat'])

    type Changed = { workflow: { id: string; inputs: string[] } }
    const { workflow } = await cli<Changed>('workflow', 'create', 'Thumbnails')
    const one = await cli<Changed>('workflow', 'add-sources', workflow.id, dog)
    expect(one.workflow.inputs).toEqual([dog])
    const all = await cli<Changed>(
      'workflow',
      'add-sources',
      workflow.id,
      '--all',
    )
    expect(all.workflow.inputs).toEqual([dog, cat])
  })

  it('needs image ids or --all, and not both', async () => {
    for (const args of [
      [],
      ['some-id', '--all'],
      ['some-id', '--search', 'a'],
    ]) {
      const selected = dispatch(COMMANDS, ['source', 'delete', ...args])
      if (selected.kind !== 'run') throw new Error('expected a command')
      await expect(
        selected.command.execute(selected.argv, {
          json: true,
          progress: false,
        }),
      ).rejects.toThrow(ValidationError)
    }
  })

  it('takes one image id for usage, no more', async () => {
    const selected = dispatch(COMMANDS, ['source', 'usage', 'a', 'b'])
    if (selected.kind !== 'run') throw new Error('expected a command')
    await expect(
      selected.command.execute(selected.argv, { json: true, progress: false }),
    ).rejects.toThrow(CliUsageError)
  })
})
