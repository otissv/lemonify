// @vitest-environment node
import { describe, expect, it } from 'vitest'

import {
  OnnxGraphError,
  WEBGPU_MAX_SPLIT_OUTPUTS,
  narrowWideSplits,
  onnxGraphNodes,
} from './onnx-graph.ts'
import { ProtoWriter } from './onnx-proto.ts'

const PARTS = 32
const FLOAT = 1
const INT64 = 7
const ATTRIBUTE_INT = 2
const ATTRIBUTE_TENSOR = 4

function int64Tensor(name: string, values: number[]): Uint8Array {
  const raw = new Uint8Array(values.length * 8)
  const view = new DataView(raw.buffer)
  for (const [index, value] of values.entries())
    view.setBigInt64(index * 8, BigInt(value), true)
  return new ProtoWriter()
    .varint(1, values.length)
    .varint(2, INT64)
    .text(8, name)
    .bytes(9, raw)
    .finish()
}

function valueInfo(name: string, width: number): Uint8Array {
  const dim = (size: number): Uint8Array =>
    new ProtoWriter().varint(1, size).finish()
  const shape = new ProtoWriter().bytes(1, dim(1)).bytes(1, dim(width)).finish()
  const tensorType = new ProtoWriter().varint(1, FLOAT).bytes(2, shape).finish()
  const type = new ProtoWriter().bytes(1, tensorType).finish()
  return new ProtoWriter().text(1, name).bytes(2, type).finish()
}

function attribute(
  name: string,
  writer: (w: ProtoWriter) => ProtoWriter,
): Uint8Array {
  return writer(new ProtoWriter().text(1, name)).finish()
}

/** X [1, 32] split into 32 parts of one along axis 1, its sizes from a Constant node (as BiRefNet's are) or an initializer. */
function splitModel(
  sizesFrom: 'constant' | 'initializer' | 'input',
): Uint8Array {
  const sizes = Array.from({ length: PARTS }, () => 1)
  const outputs = Array.from({ length: PARTS }, (_, index) => `y${index}`)
  const graph = new ProtoWriter()
  if (sizesFrom === 'constant') {
    const constant = new ProtoWriter()
      .text(2, 'sizes')
      .text(3, 'make_sizes')
      .text(4, 'Constant')
      .bytes(
        5,
        attribute('value', (w) =>
          w.bytes(5, int64Tensor('', sizes)).varint(20, ATTRIBUTE_TENSOR),
        ),
      )
      .finish()
    graph.bytes(1, constant)
  }
  const split = new ProtoWriter().text(1, 'x').text(1, 'sizes')
  for (const output of outputs) split.text(2, output)
  split
    .text(3, 'wide')
    .text(4, 'Split')
    .bytes(
      5,
      attribute('axis', (w) => w.varint(3, 1).varint(20, ATTRIBUTE_INT)),
    )
  graph.bytes(1, split.finish()).text(2, 'test')
  if (sizesFrom === 'initializer') graph.bytes(5, int64Tensor('sizes', sizes))
  graph.bytes(11, valueInfo('x', PARTS))
  if (sizesFrom === 'input') graph.bytes(11, valueInfo('sizes', PARTS))
  for (const output of ['y0', 'y17', 'y31'])
    graph.bytes(12, valueInfo(output, 1))
  const opset = new ProtoWriter().text(1, '').varint(2, 17).finish()
  return new ProtoWriter()
    .varint(1, 8)
    .bytes(8, opset)
    .bytes(7, graph.finish())
    .finish()
}

async function run(model: Uint8Array): Promise<number[]> {
  process.env.ORT_DISABLE_TELEMETRY = '1'
  const ort = await import('onnxruntime-node')
  const session = await ort.InferenceSession.create(model)
  const x = Float32Array.from({ length: PARTS }, (_, index) => index + 0.5)
  const out = await session.run({ x: new ort.Tensor('float32', x, [1, PARTS]) })
  const values: number[] = []
  for (const name of ['y0', 'y17', 'y31']) {
    const data = out[name]?.data
    if (!(data instanceof Float32Array)) throw new Error(`No ${name}.`)
    values.push(...data)
  }
  await session.release()
  return values
}

describe('narrowWideSplits', () => {
  it.each(['constant', 'initializer'] as const)(
    'rewrites a Split into more parts than one WebGPU shader can write as narrower Splits that give the same parts (sizes from a %s)',
    async (sizesFrom) => {
      const wide = splitModel(sizesFrom)
      const narrow = narrowWideSplits(wide, WEBGPU_MAX_SPLIT_OUTPUTS)

      const splits = onnxGraphNodes(narrow).filter(
        (node) => node.op === 'Split',
      )
      expect(splits.length).toBeGreaterThan(1)
      for (const split of splits)
        expect(split.outputs).toBeLessThanOrEqual(WEBGPU_MAX_SPLIT_OUTPUTS)
      expect(await run(narrow)).toEqual(await run(wide))
      expect(await run(narrow)).toEqual([0.5, 17.5, 31.5])
    },
  )

  it('leaves a model with no wide Split as it is', () => {
    const model = splitModel('constant')
    expect(narrowWideSplits(model, PARTS)).toBe(model)
  })

  it('refuses a wide Split whose sizes are only known when it runs', () => {
    expect(() =>
      narrowWideSplits(splitModel('input'), WEBGPU_MAX_SPLIT_OUTPUTS),
    ).toThrow(OnnxGraphError)
  })
})
