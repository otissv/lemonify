import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { describe, expect, it, vi } from 'vitest'

import type { Mask, MaskStep } from '@/features/masks/mask'
import { LibraryMaskAdder } from '@/features/masks/library-mask-adder'
import { MaskOptions, MaskStepList } from '@/features/masks/mask-options'
import { SourcesStatus, useLibraryStore } from '@/store/library-store'

const RECT: MaskStep = {
  op: 'shape',
  mode: 'add',
  strength: 100,
  shape: { kind: 'rectangle', from: [0, 0], to: [4, 4] },
}
const GRADIENT: MaskStep = {
  op: 'gradient',
  mode: 'add',
  strength: 100,
  gradient: { type: 'linear', from: [0, 0], to: [10, 0] },
}
const IMAGE_ID = '2b0c1d64-6f5e-4c0f-9a51-6d1b3c9e7a10'
const IMAGE: MaskStep = {
  op: 'image',
  mode: 'add',
  strength: 100,
  image: {
    sourceId: IMAGE_ID,
    channel: 'brightness',
    fit: 'inside',
    anchor: 'centre',
    x: 0,
    y: 0,
    scale: 100,
    rotation: 0,
  },
}

function libraryWith(fileName: string): void {
  useLibraryStore.setState({
    status: SourcesStatus.Ready,
    sources: [
      {
        id: IMAGE_ID,
        fileName,
        mediaType: 'image/png',
        bytes: 100,
        width: 10,
        height: 10,
      },
    ],
  })
}

function show(mask: Mask) {
  const onChange = vi.fn()
  render(
    <MaskOptions mask={mask} onChange={onChange}>
      <LibraryMaskAdder />
      <MaskStepList mask={mask} onChange={onChange} label="Mask steps" />
    </MaskOptions>,
  )
  return onChange
}

async function opened(label: string) {
  const user = userEvent.setup()
  await user.click(screen.getByRole('button', { name: `Edit ${label}` }))
  return { user, part: screen.getByRole('group', { name: label }) }
}

async function typed(
  user: ReturnType<typeof userEvent.setup>,
  field: HTMLElement,
  text: string,
): Promise<void> {
  await user.clear(field)
  await user.type(field, `${text}{Enter}`)
}

describe("editing each part of a mask's list (masks decision 18)", () => {
  it("opens a part's fields from its row, and closes them again", async () => {
    show({ density: 100, steps: [RECT] })
    const toggle = screen.getByRole('button', { name: 'Edit Rectangle' })

    expect(toggle).toHaveAttribute('aria-expanded', 'false')
    const { user } = await opened('Rectangle')
    expect(toggle).toHaveAttribute('aria-expanded', 'true')
    await user.click(toggle)
    expect(screen.queryByRole('group', { name: 'Rectangle' })).toBeNull()
  })

  it("sets a shape's corners, how it joins and its strength, each as one change", async () => {
    const onChange = show({ density: 100, steps: [RECT] })
    const { user, part } = await opened('Rectangle')

    await typed(
      user,
      within(part).getByRole('spinbutton', { name: 'From x' }),
      '1',
    )
    await user.click(within(part).getByRole('radio', { name: 'Subtract' }))
    await typed(
      user,
      within(part).getByRole('spinbutton', { name: 'Strength (%)' }),
      '40',
    )

    expect(onChange).toHaveBeenNthCalledWith(1, {
      density: 100,
      steps: [{ ...RECT, shape: { ...RECT.shape, from: [1, 0] } }],
    })
    expect(onChange).toHaveBeenNthCalledWith(2, {
      density: 100,
      steps: [{ ...RECT, mode: 'subtract' }],
    })
    expect(onChange).toHaveBeenNthCalledWith(3, {
      density: 100,
      steps: [{ ...RECT, strength: 40 }],
    })
  })

  it("sets a lasso's points as text, and refuses fewer than three", async () => {
    const LASSO: MaskStep = {
      op: 'shape',
      mode: 'add',
      strength: 100,
      shape: {
        kind: 'lasso',
        points: [
          [0, 0],
          [10, 0],
          [5, 8],
        ],
      },
    }
    const onChange = show({ density: 100, steps: [LASSO] })
    const { user, part } = await opened('Lasso')
    const points = within(part).getByRole('textbox', { name: 'Points' })

    expect(points).toHaveValue('0,0 10,0 5,8')
    await typed(user, points, '0,0 10.5,0 5,8 0,8')
    expect(onChange).toHaveBeenCalledWith({
      density: 100,
      steps: [
        {
          ...LASSO,
          shape: {
            kind: 'lasso',
            points: [
              [0, 0],
              [10.5, 0],
              [5, 8],
              [0, 8],
            ],
          },
        },
      ],
    })

    onChange.mockClear()
    await typed(user, points, '0,0 10,0')
    expect(onChange).not.toHaveBeenCalled()
  })

  it('keeps the strength between 0 and 100', async () => {
    const onChange = show({ density: 100, steps: [RECT] })
    const { user, part } = await opened('Rectangle')
    const strength = within(part).getByRole('spinbutton', {
      name: 'Strength (%)',
    })

    await typed(user, strength, '250')

    expect(strength).toHaveValue(100)
    expect(onChange).not.toHaveBeenCalled()
  })

  it('refuses numbers the mask cannot have, saying why, and changes nothing', async () => {
    const onChange = show({ density: 100, steps: [RECT] })
    const { user, part } = await opened('Rectangle')

    await typed(
      user,
      within(part).getByRole('spinbutton', { name: 'To x' }),
      '0',
    )

    expect(onChange).not.toHaveBeenCalled()
    expect(within(part).getByRole('alert')).toHaveTextContent(
      'A rectangle needs a width and a height.',
    )
  })

  it("sets a gradient's kind and points", async () => {
    const onChange = show({ density: 100, steps: [GRADIENT] })
    const { user, part } = await opened('Linear gradient')

    await user.click(within(part).getByRole('radio', { name: 'Radial' }))
    await typed(
      user,
      within(part).getByRole('spinbutton', { name: 'To y' }),
      '5',
    )

    expect(onChange).toHaveBeenNthCalledWith(1, {
      density: 100,
      steps: [
        { ...GRADIENT, gradient: { ...GRADIENT.gradient, type: 'radial' } },
      ],
    })
    expect(onChange).toHaveBeenNthCalledWith(2, {
      density: 100,
      steps: [{ ...GRADIENT, gradient: { ...GRADIENT.gradient, to: [10, 5] } }],
    })
  })

  it('names an image part after its image, or the AI tool that made it', () => {
    libraryWith('click-select.png')
    show({ density: 100, steps: [IMAGE] })
    expect(
      screen.getByRole('button', { name: 'Remove Click to select' }),
    ).toBeInTheDocument()
  })

  it('reads the library to name an image part when it has not been read', () => {
    const load = vi.fn(async () => {})
    useLibraryStore.setState({ status: SourcesStatus.Idle, load })
    show({ density: 100, steps: [IMAGE] })
    expect(load).toHaveBeenCalledOnce()
  })

  it("sets an image's fit and anchor, placed as a layer is (masks decision 12)", async () => {
    libraryWith('clouds.png')
    const onChange = show({ density: 100, steps: [IMAGE] })
    const { user, part } = await opened('clouds.png')

    await user.click(within(part).getByRole('radio', { name: 'Original size' }))
    await user.click(within(part).getByRole('radio', { name: 'Top left' }))

    expect(onChange.mock.calls.map(([mask]) => mask.steps[0].image)).toEqual([
      { ...IMAGE.image, fit: 'original' },
      { ...IMAGE.image, anchor: 'northwest' },
    ])
  })

  it("sets an image's channel and placement", async () => {
    libraryWith('clouds.png')
    const onChange = show({ density: 100, steps: [IMAGE] })
    const { user, part } = await opened('clouds.png')

    await user.click(within(part).getByRole('radio', { name: 'Transparency' }))
    await typed(
      user,
      within(part).getByRole('spinbutton', { name: 'Rotation (°)' }),
      '90',
    )

    expect(onChange).toHaveBeenNthCalledWith(1, {
      density: 100,
      steps: [{ ...IMAGE, image: { ...IMAGE.image, channel: 'alpha' } }],
    })
    expect(onChange).toHaveBeenNthCalledWith(2, {
      density: 100,
      steps: [{ ...IMAGE, image: { ...IMAGE.image, rotation: 90 } }],
    })
  })

  it('sets a feather, a blur, a grow, levels and curves by their numbers', async () => {
    const onChange = show({
      density: 100,
      steps: [
        { op: 'feather', radius: 3 },
        { op: 'grow', by: 2 },
        {
          op: 'curves',
          points: [
            [0, 0],
            [255, 255],
          ],
        },
      ],
    })

    const feather = await opened('Feather 3 px')
    await typed(
      feather.user,
      within(feather.part).getByRole('spinbutton', { name: 'Radius (px)' }),
      '6',
    )
    const grow = await opened('Grow 2 px')
    await typed(
      grow.user,
      within(grow.part).getByRole('spinbutton', {
        name: 'Pixels (below 0 shrinks)',
      }),
      '-4',
    )
    const curves = await opened('Curves')
    await typed(
      curves.user,
      within(curves.part).getByRole('textbox', { name: 'Points (x,y …)' }),
      '0,0 128,160 255,255',
    )

    expect(onChange.mock.calls.map(([mask]) => mask.steps)).toEqual([
      [
        { op: 'feather', radius: 6 },
        { op: 'grow', by: 2 },
        {
          op: 'curves',
          points: [
            [0, 0],
            [255, 255],
          ],
        },
      ],
      [
        { op: 'feather', radius: 3 },
        { op: 'grow', by: -4 },
        {
          op: 'curves',
          points: [
            [0, 0],
            [255, 255],
          ],
        },
      ],
      [
        { op: 'feather', radius: 3 },
        { op: 'grow', by: 2 },
        {
          op: 'curves',
          points: [
            [0, 0],
            [128, 160],
            [255, 255],
          ],
        },
      ],
    ])
  })
})

describe("Select and Mask's refinements as parts of a mask's list (masks decision 13)", () => {
  it('sets a smooth radius, a contrast and a shift of the edge by their numbers', async () => {
    const onChange = show({
      density: 100,
      steps: [
        { op: 'smooth', radius: 2 },
        { op: 'contrast', amount: 40 },
        { op: 'shift-edge', by: 25 },
      ],
    })

    const smooth = await opened('Smooth 2 px')
    await typed(
      smooth.user,
      within(smooth.part).getByRole('spinbutton', { name: 'Radius (px)' }),
      '5',
    )
    const contrast = await opened('Contrast 40%')
    await typed(
      contrast.user,
      within(contrast.part).getByRole('spinbutton', { name: 'Contrast (%)' }),
      '70',
    )
    const shift = await opened('Shift edge +25%')
    await typed(
      shift.user,
      within(shift.part).getByRole('spinbutton', {
        name: 'Shift (%, below 0 moves it in)',
      }),
      '-30',
    )

    expect(onChange.mock.calls.map(([mask]) => mask.steps)).toEqual([
      [
        { op: 'smooth', radius: 5 },
        { op: 'contrast', amount: 40 },
        { op: 'shift-edge', by: 25 },
      ],
      [
        { op: 'smooth', radius: 2 },
        { op: 'contrast', amount: 70 },
        { op: 'shift-edge', by: 25 },
      ],
      [
        { op: 'smooth', radius: 2 },
        { op: 'contrast', amount: 40 },
        { op: 'shift-edge', by: -30 },
      ],
    ])
  })
})

describe("refining a mask's edge from its options (Select and Mask, masks decision 13)", () => {
  it('adds the refinements given to the end of the list, in Select and Mask order, as one change', async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [RECT] })

    await user.click(screen.getByRole('button', { name: 'Add to mask' }))
    await user.click(screen.getByRole('menuitem', { name: 'Select and Mask' }))
    await user.type(screen.getByLabelText('Shift edge (%)'), '10')
    await user.type(screen.getByLabelText('Smooth (px)'), '1')
    await user.click(screen.getByRole('button', { name: 'Refine edge' }))

    expect(onChange).toHaveBeenCalledTimes(1)
    expect(onChange).toHaveBeenCalledWith({
      density: 100,
      steps: [RECT, { op: 'smooth', radius: 1 }, { op: 'shift-edge', by: 10 }],
    })
    expect(screen.queryByRole('group', { name: 'Select and Mask' })).toBeNull()
  })
})

describe("inverting, feathering and growing or shrinking in the mask's options", () => {
  it('adds each to the end of the list as one change, then editable like any part', async () => {
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [RECT] })

    for (const name of ['Invert', 'Feather', 'Grow', 'Shrink'])
      await user.click(screen.getByRole('button', { name }))

    expect(onChange.mock.calls.map(([mask]) => mask.steps.at(-1))).toEqual([
      { op: 'invert' },
      { op: 'feather', radius: 2 },
      { op: 'grow', by: 1 },
      { op: 'grow', by: -1 },
    ])
  })
})

describe('an image from the library as a mask (masks decision 12)', () => {
  it('adds the image chosen to the end of the list, by its brightness and placed as a new layer is', async () => {
    useLibraryStore.setState({
      status: SourcesStatus.Ready,
      sources: [
        {
          id: IMAGE.image.sourceId,
          fileName: 'clouds.png',
          mediaType: 'image/png',
          bytes: 100,
          width: 10,
          height: 10,
        },
      ],
    })
    const user = userEvent.setup()
    const onChange = show({ density: 100, steps: [RECT] })

    await user.click(screen.getByRole('button', { name: 'Add to mask' }))
    await user.click(screen.getByRole('menuitem', { name: 'Image' }))
    await user.click(
      screen.getByRole('button', { name: 'Choose an image for mask image' }),
    )
    await user.click(
      await screen.findByRole('menuitem', { name: 'clouds.png' }),
    )

    expect(onChange).toHaveBeenCalledWith({
      density: 100,
      steps: [RECT, { ...IMAGE, image: { ...IMAGE.image, fit: 'inside' } }],
    })
  })
})
