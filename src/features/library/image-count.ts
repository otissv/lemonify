/** "1 image", "1,234 images". */
export function imagesText(count: number): string {
  return count === 1 ? '1 image' : `${count.toLocaleString('en')} images`
}
