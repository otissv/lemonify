/** How many numbers there is room for at first; the room doubles when it runs out. */
const FIRST_ROOM = 256

/**
 * Numbers with room to grow, such as a stroke's dabs: room is made on the
 * first numbers and doubles when it runs out, so adding a few numbers to a
 * long list does not copy it. `view` shows the numbers in place; while
 * numbers are only added, what a view shows never changes, since a view
 * keeps the room it was made on.
 */
export class GrowingNumbers {
  #numbers = new Float32Array(0)
  #used = 0

  get used(): number {
    return this.#used
  }

  /** The numbers so far, in place. */
  view(): Float32Array<ArrayBuffer> {
    return this.#numbers.subarray(0, this.#used)
  }

  /** Adds the numbers at the end. */
  add(numbers: ArrayLike<number>): void {
    this.#makeRoom(numbers.length)
    this.#numbers.set(numbers, this.#used)
    this.#used += numbers.length
  }

  /** Keeps only the first `count` numbers: the ones after are written over by the next added, under any view that shows them. */
  cut(count: number): void {
    this.#used = Math.min(this.#used, Math.max(0, count))
  }

  #makeRoom(more: number): void {
    const needed = this.#used + more
    if (needed <= this.#numbers.length) return
    let room = Math.max(FIRST_ROOM, this.#numbers.length)
    while (room < needed) room *= 2
    const roomier = new Float32Array(room)
    roomier.set(this.#numbers.subarray(0, this.#used))
    this.#numbers = roomier
  }
}
