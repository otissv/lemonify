/** What the items of a list are called: "image" and "images". */
export type ItemNames = { one: string; many: string }

export const IMAGE_NAMES: ItemNames = { one: 'image', many: 'images' }
export const LUT_NAMES: ItemNames = { one: 'LUT', many: 'LUTs' }

/** "1 image", "1,234 images". */
export function countText(count: number, { one, many }: ItemNames): string {
  return count === 1 ? `1 ${one}` : `${count.toLocaleString('en')} ${many}`
}
