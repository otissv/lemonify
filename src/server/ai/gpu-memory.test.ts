// @vitest-environment node
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { describe, expect, it } from 'vitest'

import {
  freeGpuBytes,
  isGpuOutOfMemory,
  parseVulkanBudget,
} from './gpu-memory.ts'

const TWO_GPUS = path.join(
  import.meta.dirname,
  'vulkaninfo-two-gpus.fixture.txt',
)

describe('free graphics memory from vulkaninfo (AI tools decision 49)', () => {
  it("reads the discrete GPU's largest device-local heap, budget less usage, over an integrated one", async () => {
    const text = await readFile(TWO_GPUS, 'utf8')
    expect(parseVulkanBudget(text)).toBe(7443709952)
  })

  it('subtracts what the process already uses from the budget', async () => {
    const text = (await readFile(TWO_GPUS, 'utf8')).replace(
      'budget = 7443709952 (0x1bbae0000) (6.93 GiB)\n\t\tusage  = 0 (0x00000000) (0.00 B)',
      'budget = 7443709952 (0x1bbae0000) (6.93 GiB)\n\t\tusage  = 1000 (0x3e8) (1000 B)',
    )
    expect(parseVulkanBudget(text)).toBe(7443708952)
  })

  it('takes an integrated GPU when there is no discrete one', async () => {
    const text = (await readFile(TWO_GPUS, 'utf8')).split('GPU1:')[0] ?? ''
    expect(parseVulkanBudget(text)).toBe(43294654464)
  })

  it('knows nothing when no GPU reports a budget, or only a CPU device is there', () => {
    expect(parseVulkanBudget('')).toBeUndefined()
    expect(
      parseVulkanBudget(`GPU0:
	deviceType        = PHYSICAL_DEVICE_TYPE_CPU
	deviceName        = llvmpipe
memoryHeaps: count = 1
	memoryHeaps[0]:
		size   = 100 (0x64) (100 B)
		budget = 100 (0x64) (100 B)
		usage  = 0 (0x00000000) (0.00 B)
		flags: count = 1
			MEMORY_HEAP_DEVICE_LOCAL_BIT
`),
    ).toBeUndefined()
    expect(
      parseVulkanBudget(`GPU0:
	deviceType        = PHYSICAL_DEVICE_TYPE_DISCRETE_GPU
memoryHeaps: count = 1
	memoryHeaps[0]:
		size   = 100 (0x64) (100 B)
		flags: count = 1
			MEMORY_HEAP_DEVICE_LOCAL_BIT
`),
    ).toBeUndefined()
  })

  it('runs vulkaninfo and reads its output', async () => {
    const text = await readFile(TWO_GPUS, 'utf8')
    const calls: string[] = []
    const free = await freeGpuBytes(async (command) => {
      calls.push(command)
      return text
    })
    expect(calls).toEqual(['vulkaninfo'])
    expect(free).toBe(7443709952)
  })

  it('knows nothing when vulkaninfo is missing or fails', async () => {
    expect(
      await freeGpuBytes(async () => {
        throw new Error('spawn vulkaninfo ENOENT')
      }),
    ).toBeUndefined()
  })
})

describe('recognising that the GPU ran out of memory (AI tools decision 49)', () => {
  it("recognises Vulkan's out-of-memory error and the invalid buffer Dawn reports after it", () => {
    expect(
      isGpuOutOfMemory(
        new Error('vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY'),
      ),
    ).toBe(true)
    expect(
      isGpuOutOfMemory(
        new Error(
          'WebGPU error scope failed. type=2. [Invalid Buffer (unlabeled)] is invalid due to a previous error.\n - While validating entries[1]',
        ),
      ),
    ).toBe(true)
  })

  it('looks through the causes an engine wraps it in', () => {
    const cause = new Error('Failed to allocate memory: out of memory')
    expect(isGpuOutOfMemory(new Error('BiRefNet failed.', { cause }))).toBe(
      true,
    )
  })

  it('leaves every other failure alone, such as a missing kernel or a damaged model', () => {
    expect(
      isGpuOutOfMemory(new Error('Too many storage buffers in shader.')),
    ).toBe(false)
    expect(isGpuOutOfMemory(new Error('Protobuf parsing failed.'))).toBe(false)
    expect(isGpuOutOfMemory('VK_ERROR_DEVICE_LOST')).toBe(false)
  })
})
