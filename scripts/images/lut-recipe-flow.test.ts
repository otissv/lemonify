// @vitest-environment node
import { writeFile } from 'node:fs/promises'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { writeCube } from '../../src/features/luts/cube-file.ts'
import { identityLut } from '../../src/features/luts/lut.ts'
import type { LutSummary } from '../../src/features/luts/lut.schema.ts'
import type { RecipeView } from '../../src/features/luts/recipe-view.ts'
import { cli, flow, setUpFlowFolders } from './flow-test-kit.ts'

setUpFlowFolders()

afterEach(() => {
  process.exitCode = undefined
})

type Imported = { lut: LutSummary; added: boolean; message?: string }
type Recipe = { recipe: RecipeView }

async function importLut(name: string, size: number): Promise<Imported> {
  const file = path.join(flow.workDir, name)
  await writeFile(file, writeCube(identityLut(size), 'test'))
  return cli<Imported>('lut', 'import', file)
}

const stepIds = ({ recipe }: Recipe): string[] =>
  recipe.steps.map(({ id }) => id)

describe('LUTs and their recipes through the CLI', () => {
  it('says when a LUT is in the library already, and adds a copy under another name', async () => {
    const first = await importLut('one.cube', 2)
    expect(first).toMatchObject({ lut: { name: 'one' }, added: true })
    expect(await importLut('one.cube', 2)).toEqual({
      lut: first.lut,
      added: false,
      message: 'Already in your library.',
    })
    const copy = await importLut('two.cube', 2)
    expect(copy).toMatchObject({ lut: { name: 'two' }, added: true })

    await cli('lut', 'delete', first.lut.id)

    const { luts } = await cli<{ luts: LutSummary[] }>('lut', 'list')
    expect(luts).toEqual([copy.lut])
  })

  it('edits a recipe step by step and takes it back, leaving the LUT as it is', async () => {
    const { lut } = await importLut('look.cube', 2)
    const start = await cli<Recipe>('lut', 'edit', lut.id)
    const [base = ''] = stepIds(start)

    const added = await cli<Recipe>(
      'lut',
      'step',
      'add',
      lut.id,
      '--op',
      'negate',
    )
    const [, negate = ''] = stepIds(added)
    const step = (name: string, ...rest: string[]) =>
      cli<Recipe>('lut', 'step', name, lut.id, ...rest)

    expect(stepIds(await step('move', negate, '0'))).toEqual([negate, base])
    expect((await step('disable', negate)).recipe.steps[0]).toMatchObject({
      enabled: false,
    })
    await step('enable', negate)
    expect(
      (await step('rename', negate, 'Flip')).recipe.steps[0],
    ).toMatchObject({ name: 'Flip' })
    expect(
      (await step('set', base, '--lut-input', 'linear')).recipe.steps[1],
    ).toMatchObject({ input: 'linear' })
    const grouped = await step('group', `${negate},${base}`)
    const [group = ''] = stepIds(grouped)
    expect(stepIds(grouped)).toHaveLength(1)
    expect(stepIds(await step('ungroup', group))).toEqual([negate, base])
    expect(stepIds(await step('remove', negate))).toEqual([base])

    const undone = await cli<Recipe>('lut', 'undo', lut.id)
    expect(stepIds(undone)).toEqual([negate, base])
    const redone = await cli<Recipe>('lut', 'redo', lut.id)
    expect(stepIds(redone)).toEqual([base])
    const { luts } = await cli<{ luts: LutSummary[] }>('lut', 'list')
    expect(luts).toEqual([lut])
  })

  it('refuses a step a LUT cannot hold, and settings that do not go together', async () => {
    const { lut } = await importLut('look.cube', 2)
    for (const flags of [
      ['--op', 'blur'],
      [],
      ['--op', 'negate', '--lut', lut.id],
      ['--op', 'negate', '--lut-input', 'linear'],
      ['--lut', lut.id, '--options', '{}'],
    ]) {
      await expect(
        cli('lut', 'step', 'add', lut.id, ...flags),
      ).rejects.toThrow()
    }
    expect((await cli<Recipe>('lut', 'edit', lut.id)).recipe.revision).toBe(0)
  })
})
