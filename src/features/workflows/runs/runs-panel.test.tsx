import { fireEvent, screen, waitFor, within } from '@testing-library/react'
import type { QueryClient } from '@tanstack/react-query'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { RunsPanel } from '@/features/workflows/runs/runs-panel'
import {
  cancelRun,
  deleteRun,
  listRuns,
  runWorkflow,
} from '@/features/workflows/workflows-client'
import { RunState, RunItemState } from '@/features/workflows/workflow-run'
import type { RunView } from '@/features/workflows/workflow-run'
import { resetStores } from '@/store/reset-stores'
import { libraryImage, setLibrary } from '@/test/images-client'
import { renderWithQuery } from '@/test/render-with-query'
import { runPage } from '@/test/workflow-fixtures'

vi.mock(
  '@/features/sources/images-client',
  () => import('@/test/images-client'),
)
vi.mock('@/features/workflows/workflows-client', () => ({
  getRun: vi.fn(),
  listRuns: vi.fn(),
  runWorkflow: vi.fn(),
  cancelRun: vi.fn(),
  deleteRun: vi.fn(),
  updateWorkflow: vi.fn(),
  deleteWorkflow: vi.fn(),
  freeWorkflowName: vi.fn(),
}))

const WORKFLOW_ID = 'wf'
const NOW = '2026-01-01T14:02:00.000Z'
const INPUTS = ['a', 'b', 'c']

function run(overrides: Partial<RunView> = {}): RunView {
  return {
    id: 'run-1',
    number: 1,
    workflowId: WORKFLOW_ID,
    sourceIds: INPUTS,
    state: RunState.Done,
    createdAt: NOW,
    finishedAt: NOW,
    jobs: {
      total: 3,
      waiting: 0,
      running: 0,
      done: 3,
      failed: 0,
      cancelled: 0,
    },
    progress: 1,
    errors: [],
    items: INPUTS.map((sourceId) => ({
      sourceId,
      state: RunItemState.Done,
      resultIds: [`res-${sourceId}`],
    })),
    ...overrides,
  }
}

function seedRuns(runs: RunView[]): void {
  vi.mocked(listRuns).mockResolvedValue(runPage(...runs))
}

function imageName(id: string): string {
  return `${id}.png`
}

async function renderPanel(
  inputs: ReadonlyArray<string> = INPUTS,
): Promise<QueryClient> {
  const { queryClient } = renderWithQuery(
    <RunsPanel
      workflowId={WORKFLOW_ID}
      inputs={inputs}
      imageName={imageName}
    />,
  )
  await waitFor(() => expect(queryClient.isFetching()).toBe(0))
  return queryClient
}

beforeEach(() => {
  resetStores()
  setLibrary(...INPUTS.map((id) => libraryImage(id)))
  vi.mocked(listRuns).mockResolvedValue(runPage())
})

afterEach(() => {
  vi.resetAllMocks()
})

describe('RunsPanel', () => {
  describe('a new run', () => {
    it('starts on choosing images when there are no runs, with every input image chosen', async () => {
      await renderPanel()

      const picker = screen.getByRole('region', { name: 'New run' })
      for (const name of ['a.png', 'b.png', 'c.png']) {
        expect(within(picker).getByRole('checkbox', { name })).toBeChecked()
      }
      expect(within(picker).getByText('3 of 3 chosen')).toBeVisible()
      expect(
        within(picker).getByRole('button', { name: 'Run on 3 images' }),
      ).toBeEnabled()
    })

    it('runs on the images left chosen', async () => {
      const user = userEvent.setup()
      await renderPanel()
      const picker = screen.getByRole('region', { name: 'New run' })

      await user.click(within(picker).getByRole('checkbox', { name: 'b.png' }))
      await user.click(
        within(picker).getByRole('button', { name: 'Run on 2 images' }),
      )

      await waitFor(() =>
        expect(runWorkflow).toHaveBeenCalledWith(WORKFLOW_ID, {
          ids: ['a', 'c'],
        }),
      )
    })

    it('chooses none or all, and finds images by name, choosing only those shown', async () => {
      const user = userEvent.setup()
      await renderPanel()
      const picker = screen.getByRole('region', { name: 'New run' })
      const all = within(picker).getByRole('checkbox', { name: 'Select all' })

      await user.click(all)
      expect(within(picker).getByText('0 of 3 chosen')).toBeVisible()
      expect(
        within(picker).getByRole('button', { name: 'Run on 0 images' }),
      ).toBeDisabled()
      expect(
        within(picker).getByText('Choose at least one image.'),
      ).toBeVisible()

      await user.type(
        within(picker).getByRole('searchbox', { name: 'Search images' }),
        'b',
      )
      expect(
        within(picker).queryByRole('checkbox', { name: 'a.png' }),
      ).toBeNull()
      await user.click(all)
      expect(within(picker).getByText('1 of 3 chosen')).toBeVisible()
    })

    it('ticks a range with Shift and a click', async () => {
      await renderPanel()
      const picker = screen.getByRole('region', { name: 'New run' })
      fireEvent.click(
        within(picker).getByRole('checkbox', { name: 'Select all' }),
      )

      fireEvent.click(within(picker).getByRole('checkbox', { name: 'a.png' }))
      fireEvent.click(within(picker).getByRole('checkbox', { name: 'c.png' }), {
        shiftKey: true,
      })

      expect(within(picker).getByText('3 of 3 chosen')).toBeVisible()
    })

    it('says to add input images when the workflow has none', async () => {
      await renderPanel([])

      const picker = screen.getByRole('region', { name: 'New run' })
      expect(
        within(picker).getByText('Add input images to the workflow first.'),
      ).toBeVisible()
    })
  })

  describe('the runs', () => {
    it('lists each run, newest first, and shows the newest', async () => {
      seedRuns([
        run({ id: 'run-2', number: 2, state: RunState.Running, items: [] }),
        run({ id: 'run-1' }),
      ])
      await renderPanel()

      const list = screen.getByRole('list', { name: 'Runs' })
      expect(
        within(list)
          .getAllByRole('button', { name: /^Run \d/ })
          .map((button) => button.textContent),
      ).toEqual([
        expect.stringContaining('Run 2'),
        expect.stringContaining('Run 1'),
      ])
      expect(screen.getByRole('heading', { name: 'Run 2' })).toBeVisible()
    })

    it('shows a running run’s progress and each image’s state, and stops it', async () => {
      seedRuns([
        run({
          state: RunState.Running,
          items: [
            { sourceId: 'a', state: RunItemState.Done, resultIds: ['res-a'] },
            { sourceId: 'b', state: RunItemState.Running, resultIds: [] },
            { sourceId: 'c', state: RunItemState.Waiting, resultIds: [] },
          ],
        }),
      ])
      vi.mocked(cancelRun).mockResolvedValue(run())
      const user = userEvent.setup()
      await renderPanel()
      const detail = screen.getByRole('region', { name: 'Run 1' })

      expect(
        within(detail).getByRole('progressbar', { name: 'Run progress' }),
      ).toHaveAttribute('value', '1')
      expect(within(detail).getByText('1 of 3 done')).toBeVisible()
      const images = within(detail).getByRole('list', { name: 'Images' })
      expect(within(images).getByText('Working')).toBeVisible()
      expect(within(images).getByText('Waiting')).toBeVisible()
      expect(
        within(images).getByRole('link', { name: 'Download a.png' }),
      ).toHaveAttribute('href', '/api/v1/results/res-a/file')

      await user.click(within(detail).getByRole('button', { name: 'Stop' }))
      expect(cancelRun).toHaveBeenCalledWith('run-1')
    })

    it('downloads a finished run as one zip, runs it again, retries the failed images and deletes it', async () => {
      seedRuns([
        run({
          state: RunState.Failed,
          errors: ['The image could not be read.'],
          items: [
            { sourceId: 'a', state: RunItemState.Done, resultIds: ['res-a'] },
            { sourceId: 'b', state: RunItemState.Failed, resultIds: [] },
            { sourceId: 'c', state: RunItemState.Done, resultIds: ['res-c'] },
          ],
        }),
      ])
      vi.mocked(deleteRun).mockResolvedValue(undefined)
      const user = userEvent.setup()
      await renderPanel()
      const detail = screen.getByRole('region', { name: 'Run 1' })

      expect(within(detail).getByText('2 done, 1 failed')).toBeVisible()
      expect(within(detail).getByRole('alert')).toHaveTextContent(
        'The image could not be read.',
      )
      expect(
        within(detail).getByRole('link', { name: 'Download all' }),
      ).toHaveAttribute('href', '/api/v1/runs/run-1/file')

      await user.click(
        within(detail).getByRole('button', { name: 'More actions for Run 1' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Retry failed images' }),
      )
      await waitFor(() =>
        expect(runWorkflow).toHaveBeenLastCalledWith(WORKFLOW_ID, {
          ids: ['b'],
        }),
      )

      await user.click(
        within(detail).getByRole('button', { name: 'More actions for Run 1' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Run again' }),
      )
      await waitFor(() =>
        expect(runWorkflow).toHaveBeenLastCalledWith(WORKFLOW_ID, {
          ids: ['a', 'b', 'c'],
        }),
      )

      await user.click(
        within(detail).getByRole('button', { name: 'More actions for Run 1' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete run' }),
      )
      expect(deleteRun).toHaveBeenCalledWith('run-1')
    })

    it('offers only Run again when every image failed, since retrying would run the same images', async () => {
      seedRuns([
        run({
          state: RunState.Failed,
          sourceIds: ['a', 'b'],
          items: [
            { sourceId: 'a', state: RunItemState.Failed, resultIds: [] },
            { sourceId: 'b', state: RunItemState.Failed, resultIds: [] },
          ],
        }),
      ])
      const user = userEvent.setup()
      await renderPanel()
      const detail = screen.getByRole('region', { name: 'Run 1' })

      await user.click(
        within(detail).getByRole('button', { name: 'More actions for Run 1' }),
      )

      expect(
        await screen.findByRole('menuitem', { name: 'Run again' }),
      ).toBeEnabled()
      expect(screen.queryByRole('menuitem', { name: /Retry/ })).toBeNull()
    })

    it('offers no retry when no image failed', async () => {
      seedRuns([
        run({
          items: [
            { sourceId: 'a', state: RunItemState.Done, resultIds: ['res-a'] },
          ],
        }),
      ])
      const user = userEvent.setup()
      await renderPanel()
      const detail = screen.getByRole('region', { name: 'Run 1' })

      await user.click(
        within(detail).getByRole('button', { name: 'More actions for Run 1' }),
      )

      expect(
        await screen.findByRole('menuitem', { name: 'Run again' }),
      ).toBeInTheDocument()
      expect(screen.queryByRole('menuitem', { name: /Retry/ })).toBeNull()
    })

    it('runs again only on the images the workflow still has', async () => {
      seedRuns([run()])
      const user = userEvent.setup()
      await renderPanel(['c'])
      const detail = screen.getByRole('region', { name: 'Run 1' })

      await user.click(
        within(detail).getByRole('button', { name: 'More actions for Run 1' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Run again' }),
      )

      await waitFor(() =>
        expect(runWorkflow).toHaveBeenCalledWith(WORKFLOW_ID, {
          ids: ['c'],
        }),
      )
    })

    it('says a stopped run stopped, and how far it got', async () => {
      seedRuns([
        run({
          state: RunState.Cancelled,
          items: [
            { sourceId: 'a', state: RunItemState.Done, resultIds: ['res-a'] },
            { sourceId: 'b', state: RunItemState.Cancelled, resultIds: [] },
            { sourceId: 'c', state: RunItemState.Cancelled, resultIds: [] },
          ],
        }),
      ])
      await renderPanel()

      expect(
        within(screen.getByRole('region', { name: 'Run 1' })).getByText(
          'Stopped at 1 of 3',
        ),
      ).toBeVisible()
    })

    it('opens a new run from the list, and goes back to the runs', async () => {
      seedRuns([run()])
      const user = userEvent.setup()
      await renderPanel()

      await user.click(screen.getByRole('button', { name: 'New run' }))
      expect(screen.getByRole('region', { name: 'New run' })).toBeVisible()
      await user.click(screen.getByRole('button', { name: 'Cancel' }))
      expect(screen.getByRole('region', { name: 'Run 1' })).toBeVisible()
    })

    it('shows the newest run once a run has started', async () => {
      const user = userEvent.setup()
      vi.mocked(runWorkflow).mockResolvedValue(
        run({ id: 'run-9', number: 9, state: RunState.Running }),
      )
      await renderPanel()

      await user.click(screen.getByRole('button', { name: 'Run on 3 images' }))

      expect(await screen.findByRole('region', { name: 'Run 9' })).toBeVisible()
      expect(listRuns).toHaveBeenCalledTimes(1)
    })

    it('says why a run could not start', async () => {
      vi.mocked(runWorkflow).mockRejectedValue(
        new Error('Add at least one image.'),
      )
      const user = userEvent.setup()
      await renderPanel()

      await user.click(screen.getByRole('button', { name: 'Run on 3 images' }))

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Add at least one image.',
      )
    })

    it('says why the runs could not be read', async () => {
      vi.mocked(listRuns).mockRejectedValue(
        Object.assign(new Error('Sign in first.'), { status: 401 }),
      )
      await renderPanel()

      expect(screen.getByRole('alert')).toHaveTextContent('Sign in first.')
    })

    it('puts a run back in the list when it may not be deleted, and says why', async () => {
      seedRuns([run()])
      vi.mocked(deleteRun).mockRejectedValue(new Error('Stop the run first.'))
      const user = userEvent.setup()
      await renderPanel()

      await user.click(
        screen.getByRole('button', { name: 'More actions for Run 1' }),
      )
      await user.click(
        await screen.findByRole('menuitem', { name: 'Delete run' }),
      )

      expect(await screen.findByRole('alert')).toHaveTextContent(
        'Stop the run first.',
      )
      expect(await screen.findByRole('region', { name: 'Run 1' })).toBeVisible()
    })

    it('goes to older runs a page at a time', async () => {
      vi.mocked(listRuns).mockImplementation(async ({ after }) =>
        after === undefined
          ? { ...runPage(run({ id: 'run-2', number: 2 })), next: 'older' }
          : { ...runPage(run()), previous: 'newer' },
      )
      const user = userEvent.setup()
      await renderPanel()

      await user.click(screen.getByRole('button', { name: /next/i }))

      expect(await screen.findByRole('region', { name: 'Run 1' })).toBeVisible()
    })
  })
})
