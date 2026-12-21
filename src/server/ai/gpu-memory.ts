import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

/** Runs a command and resolves its standard output. */
export type CommandOutput = (command: string) => Promise<string>

const VULKANINFO = 'vulkaninfo'
const VULKANINFO_TIMEOUT_MS = 5000
const VULKANINFO_MAX_BYTES = 16 * 1024 * 1024

/** The kinds of Vulkan device, most preferred first: Dawn picks a discrete GPU over an integrated one. */
const DEVICE_PREFERENCE = [
  'PHYSICAL_DEVICE_TYPE_DISCRETE_GPU',
  'PHYSICAL_DEVICE_TYPE_INTEGRATED_GPU',
  'PHYSICAL_DEVICE_TYPE_VIRTUAL_GPU',
] as const

interface Heap {
  size: number
  budget?: number
  usage?: number
  deviceLocal: boolean
}

interface Device {
  type: string
  heaps: Heap[]
}

const promisedExecFile = promisify(execFile)

async function vulkaninfoOutput(command: string): Promise<string> {
  const { stdout } = await promisedExecFile(command, [], {
    timeout: VULKANINFO_TIMEOUT_MS,
    maxBuffer: VULKANINFO_MAX_BYTES,
  })
  return stdout
}

function numberAfter(line: string, key: string): number | undefined {
  const match = new RegExp(`^\\s*${key}\\s*=\\s*(\\d+)`).exec(line)
  return match?.[1] === undefined ? undefined : Number(match[1])
}

function devicesOf(text: string): Device[] {
  const devices: Device[] = []
  let device: Device | undefined
  let heap: Heap | undefined
  for (const line of text.split('\n')) {
    if (/^GPU\d+:/.test(line)) {
      device = { type: '', heaps: [] }
      devices.push(device)
      heap = undefined
      continue
    }
    if (device === undefined) continue
    const type = /^\s*deviceType\s*=\s*(\S+)/.exec(line)?.[1]
    if (type !== undefined) device.type = type
    if (/^\s*memoryHeaps\[\d+\]:/.test(line)) {
      heap = { size: 0, deviceLocal: false }
      device.heaps.push(heap)
      continue
    }
    if (/^\S/.test(line)) heap = undefined
    if (heap === undefined) continue
    heap.size = numberAfter(line, 'size') ?? heap.size
    heap.budget = numberAfter(line, 'budget') ?? heap.budget
    heap.usage = numberAfter(line, 'usage') ?? heap.usage
    if (line.includes('MEMORY_HEAP_DEVICE_LOCAL_BIT')) heap.deviceLocal = true
  }
  return devices
}

function freeOf(device: Device): number | undefined {
  let largest: Heap | undefined
  for (const heap of device.heaps)
    if (heap.deviceLocal && heap.size > (largest?.size ?? -1)) largest = heap
  if (largest?.budget === undefined) return undefined
  return Math.max(largest.budget - (largest.usage ?? 0), 0)
}

/**
 * The graphics memory free on the GPU that WebGPU uses, from `vulkaninfo`'s
 * report of the `VK_EXT_memory_budget` extension (AI tools decision 49):
 * the most preferred device's largest device-local heap, its budget less its
 * usage. Undefined when no GPU reports a budget.
 */
export function parseVulkanBudget(text: string): number | undefined {
  const devices = devicesOf(text)
  for (const type of DEVICE_PREFERENCE)
    for (const device of devices)
      if (device.type === type) {
        const free = freeOf(device)
        if (free !== undefined) return free
      }
  return undefined
}

/** The free graphics memory now, or undefined when `vulkaninfo` is missing, fails or reports none. */
export async function freeGpuBytes(
  output: CommandOutput = vulkaninfoOutput,
): Promise<number | undefined> {
  try {
    return parseVulkanBudget(await output(VULKANINFO))
  } catch {
    return undefined
  }
}

const OUT_OF_MEMORY = [
  /VK_ERROR_OUT_OF_DEVICE_MEMORY/,
  /out of memory/i,
  /OutOfMemory/,
  /Invalid Buffer[^\n]*is invalid due to a previous error/,
]

/**
 * Whether a failure was the GPU running out of memory: Vulkan's error, or the
 * invalid buffer Dawn reports when an allocation before it failed. The
 * causes an engine wraps it in are searched too.
 */
export function isGpuOutOfMemory(error: unknown): boolean {
  let current: unknown = error
  for (let depth = 0; current instanceof Error && depth < 8; depth += 1) {
    const { message } = current
    if (OUT_OF_MEMORY.some((pattern) => pattern.test(message))) return true
    current = current.cause
  }
  return false
}
