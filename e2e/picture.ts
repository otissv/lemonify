import { expect } from '@playwright/test'
import type { Locator, Page } from '@playwright/test'

/** The picture the document canvas shows: a frame the browser engine drew, or an image where the server previews draw it. */
export const SHOWN_PICTURE = '[data-slot="canvas"] [data-slot="picture"]'

/** The rendered picture, not the original: the engine's frame, or the server's preview where no engine runs (decision 13 of the browser preview to-do). */
export const RENDERED_PICTURE = `${SHOWN_PICTURE}:is(canvas, img[src*="/renders/preview/"])`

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

/** The picture's own pixels, as drawn on screen before the page scales it: an image's decoded pixels, or the engine frame's. */
export async function picturePixels(picture: Locator): Promise<PicturePixels> {
  return picture.evaluate(async (element) => {
    let surface: HTMLCanvasElement
    if (element instanceof HTMLImageElement) {
      await element.decode()
      surface = document.createElement('canvas')
      surface.width = element.naturalWidth
      surface.height = element.naturalHeight
      surface.getContext('2d')?.drawImage(element, 0, 0)
    } else if (element instanceof HTMLCanvasElement) {
      surface = element
    } else {
      throw new Error('The picture is neither an image nor a canvas.')
    }
    const context = surface.getContext('2d')
    if (context === null) throw new Error('No 2D context.')
    const { data } = context.getImageData(0, 0, surface.width, surface.height)
    return { width: surface.width, height: surface.height, data: [...data] }
  })
}

/** The size of the picture's own pixels as drawn: the image's natural size, or the engine frame's. */
export async function pictureSize(picture: Locator): Promise<[number, number]> {
  return picture.evaluate((element) =>
    element instanceof HTMLImageElement
      ? [element.naturalWidth, element.naturalHeight]
      : [
          (element as HTMLCanvasElement).width,
          (element as HTMLCanvasElement).height,
        ],
  )
}

/** The RGBA of the picture at a share of its width and height. */
export async function pixelAt(
  picture: Locator,
  x: number,
  y: number,
): Promise<number[]> {
  const { width, height, data } = await picturePixels(picture)
  const at = (Math.floor(y * height) * width + Math.floor(x * width)) * 4
  return data.slice(at, at + 4)
}
