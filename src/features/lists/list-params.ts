import { z } from 'zod'

import type { Sorts } from '@/features/lists/list-query'

export const SELECT_ALL = 'all'
const STORAGE_PREFIX = 'lemonify.list.'

/** One list of a page. */
export type ListOptions<TSorts extends Sorts = Sorts> = {
  /** Names what is saved in this browser, so each list keeps its own. */
  list: string
  /** Put before each name in the address, as in `runs.sort`, on a page with more than one list. */
  prefix?: string
  sorts: TSorts
}

/** What a list shows. */
export type ListParams<TSort extends string = string> = {
  q?: string
  sort?: TSort
  /** The cursor of the page shown; none is the first page. */
  after?: string
  before?: string
  /** All that the search finds are selected, those not loaded included (decision 21 of the API design). Never saved. */
  select?: typeof SELECT_ALL
}

/** The parameters of an address, by name. */
export type Search = Record<string, unknown>

const NAMES = ['q', 'sort', 'after', 'before', 'select'] as const

function nameIn(prefix: string | undefined, name: string): string {
  return prefix === undefined ? name : `${prefix}.${name}`
}

function text(value: unknown): string | undefined {
  return typeof value === 'string' && value !== '' ? value : undefined
}

function readParams<TSorts extends Sorts>(
  values: Search,
  sorts: TSorts,
): ListParams<TSorts[number]> {
  const sort = sorts.find((each) => each === values.sort)
  const after = text(values.after)
  const before = after === undefined ? text(values.before) : undefined
  const params: ListParams<TSorts[number]> = {}
  // An address can hold a number, such as a search for 2024.
  const q = text(typeof values.q === 'number' ? String(values.q) : values.q)
  if (q !== undefined) params.q = q
  if (sort !== undefined) params.sort = sort
  if (after !== undefined) params.after = after
  if (before !== undefined) params.before = before
  if (values.select === SELECT_ALL) params.select = SELECT_ALL
  return params
}

/** What the list's parameters are called in the address. */
export function namesInAddress({ prefix }: ListOptions): string[] {
  return NAMES.map((name) => nameIn(prefix, name))
}

/** What the address says of a list; a value that is not one of the list's is left out. */
export function paramsInAddress<TSorts extends Sorts>(
  search: Search,
  { prefix, sorts }: ListOptions<TSorts>,
): ListParams<TSorts[number]> {
  const values: Search = {}
  for (const name of NAMES) values[name] = search[nameIn(prefix, name)]
  return readParams(values, sorts)
}

/** The address's parameters with a list's replaced, every other one kept. One the list does not have is there without a value, so a route that keeps a list's parameters from page to page can tell it was taken out. */
export function addressWith(
  search: Search,
  { prefix }: ListOptions,
  params: ListParams,
): Search {
  const next: Search = { ...search }
  for (const name of NAMES) next[nameIn(prefix, name)] = params[name]
  return next
}

/** For a route's `validateSearch`: the parameters of its lists, those that are not valid dropped. */
export function listsInAddress(...lists: ReadonlyArray<ListOptions>) {
  return (search: Search): Search => {
    let valid: Search = {}
    for (const list of lists) {
      valid = addressWith(valid, list, paramsInAddress(search, list))
    }
    return valid
  }
}

/** The list with a search or order changed. Its place and what was selected belonged to the one before, so both go. */
export function withView<TSort extends string>(
  { q, sort }: ListParams<TSort>,
  change: Pick<ListParams<TSort>, 'q' | 'sort'>,
): ListParams<TSort> {
  const next = { q, sort, ...change }
  return {
    ...(next.q === undefined || next.q === '' ? {} : { q: next.q }),
    ...(next.sort === undefined ? {} : { sort: next.sort }),
  }
}

const savedSchema = z.record(z.string(), z.unknown())

/** What was last chosen for the list in this browser. */
export function savedParams<TSorts extends Sorts>({
  list,
  sorts,
}: ListOptions<TSorts>): ListParams<TSorts[number]> {
  try {
    const saved = localStorage.getItem(STORAGE_PREFIX + list)
    if (saved === null) return {}
    const { select: _never, ...values } = savedSchema.parse(JSON.parse(saved))
    return readParams(values, sorts)
  } catch {
    // Storage can be off or hold something else; the list then starts as new.
    return {}
  }
}

/** The address with what was last chosen for the list in this browser, or undefined when the address says something of the list or nothing was chosen. */
export function savedAddress(
  search: Search,
  options: ListOptions,
): Search | undefined {
  if (Object.keys(paramsInAddress(search, options)).length > 0) return undefined
  const saved = savedParams(options)
  if (Object.keys(saved).length === 0) return undefined
  return addressWith(search, options, saved)
}

/** Remembers what was chosen for the list; select all is in the address only. */
export function saveParams(
  { list }: ListOptions,
  { select: _never, ...params }: ListParams,
): void {
  try {
    localStorage.setItem(STORAGE_PREFIX + list, JSON.stringify(params))
  } catch {
    // Storage can be off or full; the address still holds it.
  }
}
