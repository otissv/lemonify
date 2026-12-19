/** A cube LUT of `size` points a side, giving each grid point the colour `map` gives it. */
export function cubeFile(size: number, map: (value: number) => number): string {
  const axis: number[] = []
  for (let step = 0; step < size; step += 1) axis.push(map(step / (size - 1)))
  const rows: string[] = []
  for (const blue of axis) {
    for (const green of axis) {
      for (const red of axis) rows.push(`${red} ${green} ${blue}`)
    }
  }
  return `LUT_3D_SIZE ${size}\n${rows.join('\n')}\n`
}
