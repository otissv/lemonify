// @vitest-environment node
import { describe, expect, it } from 'vitest'

import type { OnnxDevice } from '../config/config.ts'
import { CpuReason, PlacedSessions } from './placed-sessions.ts'

const GB = 1024 ** 3

class FakeSession {
  released = false
  constructor(readonly device: OnnxDevice) {}
  async release(): Promise<void> {
    this.released = true
  }
}

function placed(options: { device?: OnnxDevice; free?: number | undefined }) {
  const loads: OnnxDevice[] = []
  const sessions: FakeSession[] = []
  const reasons: CpuReason[] = []
  const pool = new PlacedSessions<FakeSession>({
    device: options.device ?? 'webgpu',
    freeGpuBytes: async () => options.free,
  })
  const load = async (device: OnnxDevice): Promise<FakeSession> => {
    loads.push(device)
    const session = new FakeSession(device)
    sessions.push(session)
    return session
  }
  return {
    pool,
    load,
    loads,
    sessions,
    reasons,
    onCpu: (reason: CpuReason) => reasons.push(reason),
  }
}

describe('placing a model on the GPU or the CPU (AI tools decision 49)', () => {
  it('loads on the GPU when the model fits in the free graphics memory, and keeps it for later pictures', async () => {
    const { pool, load, loads, reasons, onCpu } = placed({ free: 8 * GB })
    const use = async (session: FakeSession) => session.device
    expect(await pool.run('m', 7 * GB, load, use, onCpu)).toBe('webgpu')
    expect(await pool.run('m', 7 * GB, load, use, onCpu)).toBe('webgpu')
    expect(loads).toEqual(['webgpu'])
    expect(reasons).toEqual([])
  })

  it('loads on the CPU, and says why, when the model does not fit', async () => {
    const { pool, load, loads, reasons, onCpu } = placed({ free: 6 * GB })
    expect(
      await pool.run('m', 7 * GB, load, async (s) => s.device, onCpu),
    ).toBe('cpu')
    expect(loads).toEqual(['cpu'])
    expect(reasons).toEqual([CpuReason.NoRoom])
  })

  it('tries the GPU when the free memory is not known', async () => {
    const { pool, load, loads } = placed({ free: undefined })
    await pool.run(
      'm',
      7 * GB,
      load,
      async (s) => s.device,
      () => {},
    )
    expect(loads).toEqual(['webgpu'])
  })

  it('uses a model already loaded on the GPU without asking for room again', async () => {
    let free = 8 * GB
    const pool = new PlacedSessions<FakeSession>({
      device: 'webgpu',
      freeGpuBytes: async () => free,
    })
    const load = async (device: OnnxDevice) => new FakeSession(device)
    await pool.run(
      'm',
      7 * GB,
      load,
      async (s) => s.device,
      () => {},
    )
    free = 1 * GB
    expect(
      await pool.run(
        'm',
        7 * GB,
        load,
        async (s) => s.device,
        () => {},
      ),
    ).toBe('webgpu')
  })

  it('never touches the GPU when the server runs on the CPU', async () => {
    const { pool, load, loads, reasons, onCpu } = placed({
      device: 'cpu',
      free: 100 * GB,
    })
    expect(await pool.run('m', 1, load, async (s) => s.device, onCpu)).toBe(
      'cpu',
    )
    expect(loads).toEqual(['cpu'])
    expect(reasons).toEqual([])
  })

  it('frees the GPU copy and runs the picture again on the CPU when the GPU runs out of memory while running', async () => {
    const { pool, load, loads, sessions, reasons, onCpu } = placed({
      free: 8 * GB,
    })
    const use = async (session: FakeSession) => {
      if (session.device === 'webgpu')
        throw new Error(
          'vkAllocateMemory failed with VK_ERROR_OUT_OF_DEVICE_MEMORY',
        )
      return 'done on the CPU'
    }
    expect(await pool.run('m', 7 * GB, load, use, onCpu)).toBe(
      'done on the CPU',
    )
    expect(loads).toEqual(['webgpu', 'cpu'])
    expect(sessions[0]?.released).toBe(true)
    expect(reasons).toEqual([CpuReason.RanOut])
  })

  it('loads on the CPU when loading on the GPU runs out of memory', async () => {
    const reasons: CpuReason[] = []
    const pool = new PlacedSessions<FakeSession>({
      device: 'webgpu',
      freeGpuBytes: async () => undefined,
    })
    const loads: OnnxDevice[] = []
    const load = async (device: OnnxDevice) => {
      loads.push(device)
      if (device === 'webgpu')
        throw new Error('Failed to allocate memory: out of memory')
      return new FakeSession(device)
    }
    expect(
      await pool.run(
        'm',
        GB,
        load,
        async (s) => s.device,
        (r) => reasons.push(r),
      ),
    ).toBe('cpu')
    expect(loads).toEqual(['webgpu', 'cpu'])
    expect(reasons).toEqual([CpuReason.RanOut])
  })

  it('keeps a model on the CPU after the GPU ran out of memory with it, saying so for each picture, without loading it on the GPU again', async () => {
    const { pool, load, loads, reasons, onCpu } = placed({ free: 9 * GB })
    const use = async (s: FakeSession) => {
      if (s.device === 'webgpu')
        throw new Error('VK_ERROR_OUT_OF_DEVICE_MEMORY')
      return s.device
    }
    expect(await pool.run('m', 7 * GB, load, use, onCpu)).toBe('cpu')
    expect(await pool.run('m', 7 * GB, load, use, onCpu)).toBe('cpu')
    expect(loads).toEqual(['webgpu', 'cpu'])
    expect(reasons).toEqual([CpuReason.RanOut, CpuReason.RanOut])
  })

  it('tries the GPU for a later picture once there is room, after there was none', async () => {
    let free = 6 * GB
    const pool = new PlacedSessions<FakeSession>({
      device: 'webgpu',
      freeGpuBytes: async () => free,
    })
    const load = async (device: OnnxDevice) => new FakeSession(device)
    const use = async (s: FakeSession) => s.device
    expect(await pool.run('m', 7 * GB, load, use, () => {})).toBe('cpu')
    free = 8 * GB
    expect(await pool.run('m', 7 * GB, load, use, () => {})).toBe('webgpu')
  })

  it('tries the GPU again after it ran out once it is closed and opened anew', async () => {
    const { pool, load, loads } = placed({ free: 9 * GB })
    let fail = true
    const use = async (s: FakeSession) => {
      if (s.device === 'webgpu' && fail)
        throw new Error('VK_ERROR_OUT_OF_DEVICE_MEMORY')
      return s.device
    }
    await pool.run('m', 7 * GB, load, use, () => {})
    await pool.close()
    fail = false
    expect(await pool.run('m', 7 * GB, load, use, () => {})).toBe('webgpu')
    expect(loads).toEqual(['webgpu', 'cpu', 'webgpu'])
  })

  it('passes on every other failure without trying the CPU', async () => {
    const { pool, load, loads } = placed({ free: 8 * GB })
    await expect(
      pool.run(
        'm',
        GB,
        load,
        async () => {
          throw new Error('Protobuf parsing failed.')
        },
        () => {},
      ),
    ).rejects.toThrow('Protobuf parsing failed.')
    expect(loads).toEqual(['webgpu'])
  })

  it('frees every model it holds when closed', async () => {
    const { pool, load, sessions } = placed({ free: 8 * GB })
    await pool.run(
      'a',
      GB,
      load,
      async (s) => s,
      () => {},
    )
    await pool.run(
      'b',
      9 * GB,
      load,
      async (s) => s,
      () => {},
    )
    await pool.close()
    expect(sessions.map((s) => [s.device, s.released])).toEqual([
      ['webgpu', true],
      ['cpu', true],
    ])
  })

  it('frees the models it holds on the GPU when asked, keeping those on the CPU, and loads them again when next used', async () => {
    const pool = new PlacedSessions<FakeSession>({
      device: 'webgpu',
      freeGpuBytes: async () => 8 * GB,
    })
    const sessions: FakeSession[] = []
    const load = async (device: OnnxDevice) => {
      const session = new FakeSession(device)
      sessions.push(session)
      return session
    }
    const use = async (session: FakeSession) => session.device
    await pool.run('gpu', GB, load, use, () => {})
    await pool.run('cpu', 9 * GB, load, use, () => {})
    await pool.releaseGpu()
    expect(sessions.map(({ device, released }) => [device, released])).toEqual([
      ['webgpu', true],
      ['cpu', false],
    ])
    expect(await pool.run('gpu', GB, load, use, () => {})).toBe('webgpu')
    expect(sessions).toHaveLength(3)
  })
})
