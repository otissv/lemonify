import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'

interface ListSortProps<TSort extends string> {
  label: string
  value: TSort
  /** What each order is called, in the order they are offered. */
  names: Readonly<Partial<Record<TSort, string>>>
  onSort: (sort: TSort) => void
}

/** Which order a list is in. */
export function ListSort<TSort extends string>({
  label,
  value,
  names,
  onSort,
}: ListSortProps<TSort>): React.JSX.Element {
  const sorts = Object.keys(names) as TSort[]

  function handleChange(next: string): void {
    const sort = sorts.find((each) => each === next)
    if (sort !== undefined) onSort(sort)
  }

  return (
    <Select value={value} onValueChange={handleChange}>
      <SelectTrigger size="sm" aria-label={label} className="w-full">
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        {sorts.map((sort) => (
          <SelectItem key={sort} value={sort}>
            {names[sort]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  )
}
