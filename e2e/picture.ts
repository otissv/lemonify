import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

/** The picture the document canvas shows: a frame the browser engine drew, or an image where the server previews draw it. */
export const SHOWN_PICTURE = '[data-slot="canvas"] [data-slot="picture"]'

/** The rendered picture, not the original: the engine's frame, or the server's preview where no engine runs (decision 13 of the browser preview to-do). */
export const RENDERED_PICTURE = `${SHOWN_PICTURE}:is([data-picture-key], img[src*="/renders/preview/"])`

/** Drawing starts with software graphics here, which takes longer than Playwright waits by itself when the machine is busy. */
const FIRST_PICTURE_TIMEOUT = 20_000

/** Waits until the canvas shows a picture. */
export async function expectPictureShown(page: Page): Promise<void> {
  await expect(page.locator(SHOWN_PICTURE)).toBeVisible({
    timeout: FIRST_PICTURE_TIMEOUT,
  })
}

/** Says the server is still making its part of the picture (decision 5). */
const RENDERING_BADGE = '[data-slot="rendering-badge"]'

export interface PicturePixels {
  width: number
  height: number
  /** RGBA rows, top row first, alpha not premultiplied. */
  data: number[]
}

/** Waits until the canvas shows its rendered picture, up to date. */
export async function expectRendered(
  page: Page,
  timeout: number,
): Promise<Locator> {
  const picture = page.locator(RENDERED_PICTURE)
  await expect(picture).toBeVisible({ timeout })
  await expect(page.locator(RENDERING_BADGE)).toHaveCount(0, { timeout })
  return picture
}

/** What names the picture shown: the engine frame's render key, or the image's address. */
export async function pictureIdentity(picture: Locator): Promise<string> {
  return picture.evaluate((element) =>
    element instanceof HTMLImageElement
      ? element.src
      : (element.getAttribute('data-picture-key') ?? ''),
  )
}

/** A place in the picture, as shares of its width and height. */
interface PicturePoint {
  x: number
  y: number
}

/**
 * The picture's own pixels, as drawn on screen before the page scales it: an
 * image's decoded pixels, or the engine frame's sharpest level, put together
 * from its tiles (decision 27 of the browser preview to-do). A frame whose
 * sharpest level is not drawn in full has no such picture, and fails.
 * With a point, only that pixel leaves the browser: a whole picture takes
 * seconds to hand over when the machine is busy.
 */
export async function picturePixels(
  picture: Locator,
  point?: PicturePoint,
): Promise<PicturePixels> {
  return picture.evaluate(async (element, at) => {
    const surface = document.createElement('canvas')
    if (element instanceof HTMLImageElement) {
      await element.decode()
      surface.width = element.naturalWidth
      surface.height = element.naturalHeight
      surface.getContext('2d')?.drawImage(element, 0, 0)
    } else if (element.hasAttribute('data-picture-key')) {
      const tiles = [
        ...element.querySelectorAll<HTMLCanvasElement>(
          'canvas[data-slot="picture-tile"]',
        ),
      ].map((tile) => {
        const share = (value: string): number => Number.parseFloat(value) / 100
        const width = Math.round(tile.width / share(tile.style.width))
        const height = Math.round(tile.height / share(tile.style.height))
        const left = Math.round(share(tile.style.left) * width)
        const top = Math.round(share(tile.style.top) * height)
        return { tile, width, height, left, top }
      })
      const width = Math.max(...tiles.map((tile) => tile.width))
      const sharpest = tiles.filter((tile) => tile.width === width)
      const height = sharpest[0]?.height ?? 0
      let covered = 0
      for (const { tile } of sharpest) covered += tile.width * tile.height
      if (covered !== width * height) {
        throw new Error('The frame’s sharpest level is not drawn in full.')
      }
      surface.width = width
      surface.height = height
      const drawing = surface.getContext('2d')
      for (const { tile, left, top } of sharpest) {
        drawing?.drawImage(tile, left, top)
      }
    } else {
      throw new Error('The picture is neither an image nor an engine frame.')
    }
    const context = surface.getContext('2d')
    if (context === null) throw new Error('No 2D context.')
    const { width, height } = surface
    const { data } =
      at === undefined
        ? context.getImageData(0, 0, width, height)
        : context.getImageData(
            Math.floor(at.x * width),
            Math.floor(at.y * height),
            1,
            1,
          )
    return { width, height, data: [...data] }
  }, point)
}

/** The size of the picture's own pixels as drawn: the image's natural size, or that of the engine frame's sharpest level. */
export async function pictureSize(picture: Locator): Promise<[number, number]> {
  const { width, height } = await picturePixels(picture, { x: 0, y: 0 })
  return [width, height]
}

/** The RGBA of the picture at a share of its width and height. */
export async function pixelAt(
  picture: Locator,
  x: number,
  y: number,
): Promise<number[]> {
  const { data } = await picturePixels(picture, { x, y })
  return data
}
