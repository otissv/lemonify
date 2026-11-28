// @vitest-environment node
import { afterEach, describe, expect, it } from 'vitest'

import { ImageOptionsError } from '../../src/lib/images/errors.ts'
import { CliUsageError } from './cli.ts'
import { COMMANDS } from './commands/index.ts'
import { dispatch } from './dispatch.ts'
import { cli, makeImage, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

afterEach(() => {
  process.exitCode = undefined
})

type Added = { source: { id: string; fileName: string } }
type Users = { users: Array<{ kind: string; id: string; name: string }> }
type Deleted = {
  deleted: string[]
  refused: Array<{ id: string; kind: string; reason: string }>
}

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

    const result = await cli<Deleted>('source', 'delete', used, free, spare)

    expect(result).toEqual({
      deleted: [free, spare],
      refused: [
        {
          id: used,
          kind: 'conflict',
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
    const result = await cli<Deleted>('source', 'delete', 'nope')

    expect(result.refused).toEqual([
      { id: 'nope', kind: 'not-found', reason: 'That image does not exist.' },
    ])
    expect(process.exitCode).toBe(3)
  })

  it('exits with success when every image was deleted, also from --job', async () => {
    const free = await addImage('free.png', '#222222')

    expect(
      await cli<Deleted>(
        'source',
        'delete',
        '--job',
        JSON.stringify({ ids: [free] }),
      ),
    ).toEqual({ deleted: [free], refused: [] })
    expect(process.exitCode).toBeUndefined()
  })

  it('needs at least one image id', async () => {
    const selected = dispatch(COMMANDS, ['source', 'delete'])
    if (selected.kind !== 'run') throw new Error('expected a command')
    await expect(
      selected.command.execute(selected.argv, { json: true, progress: false }),
    ).rejects.toThrow(ImageOptionsError)
  })

  it('takes one image id for usage, no more', async () => {
    const selected = dispatch(COMMANDS, ['source', 'usage', 'a', 'b'])
    if (selected.kind !== 'run') throw new Error('expected a command')
    await expect(
      selected.command.execute(selected.argv, { json: true, progress: false }),
    ).rejects.toThrow(CliUsageError)
  })
})
