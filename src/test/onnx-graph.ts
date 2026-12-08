/**
 * The nodes of an ONNX model's main graph with how many tensors each reads
 * and writes, read straight from the protobuf (ModelProto.graph is field 7,
 * GraphProto.node field 1, NodeProto input 1, output 2, name 3, op_type 4),
 * so a test can check a model against WebGPU's limits without the onnx
 * package.
 */
export interface OnnxGraphNode {
  name: string
  op: string
  inputs: number
  outputs: number
}

const WIRE_VARINT = 0
const WIRE_FIXED64 = 1
const WIRE_BYTES = 2
const WIRE_FIXED32 = 5
const MODEL_GRAPH = 7
const GRAPH_NODE = 1
const NODE_INPUT = 1
const NODE_OUTPUT = 2
const NODE_NAME = 3
const NODE_OP = 4

type FieldVisitor = (field: number, start: number, end: number) => void

function varint(bytes: Uint8Array, at: number): [number, number] {
  let value = 0
  let scale = 1
  let position = at
  for (;;) {
    const byte = bytes[position] ?? 0
    position += 1
    value += (byte & 0x7f) * scale
    if ((byte & 0x80) === 0) return [value, position]
    scale *= 128
  }
}

function eachBytesField(
  bytes: Uint8Array,
  start: number,
  end: number,
  visit: FieldVisitor,
): void {
  let at = start
  while (at < end) {
    const [key, next] = varint(bytes, at)
    at = next
    const wire = key % 8
    if (wire === WIRE_VARINT) at = varint(bytes, at)[1]
    else if (wire === WIRE_FIXED64) at += 8
    else if (wire === WIRE_FIXED32) at += 4
    else if (wire === WIRE_BYTES) {
      const [length, body] = varint(bytes, at)
      visit(Math.floor(key / 8), body, body + length)
      at = body + length
    } else throw new Error(`Unknown protobuf wire type ${wire}.`)
  }
}

function nodeAt(bytes: Uint8Array, start: number, end: number): OnnxGraphNode {
  const decoder = new TextDecoder()
  const node: OnnxGraphNode = { name: '', op: '', inputs: 0, outputs: 0 }
  eachBytesField(bytes, start, end, (field, from, to) => {
    if (field === NODE_INPUT && to > from) node.inputs += 1
    else if (field === NODE_OUTPUT) node.outputs += 1
    else if (field === NODE_NAME)
      node.name = decoder.decode(bytes.subarray(from, to))
    else if (field === NODE_OP)
      node.op = decoder.decode(bytes.subarray(from, to))
  })
  return node
}

export function onnxGraphNodes(bytes: Uint8Array): OnnxGraphNode[] {
  const nodes: OnnxGraphNode[] = []
  eachBytesField(bytes, 0, bytes.length, (field, start, end) => {
    if (field !== MODEL_GRAPH) return
    eachBytesField(bytes, start, end, (inner, from, to) => {
      if (inner === GRAPH_NODE) nodes.push(nodeAt(bytes, from, to))
    })
  })
  return nodes
}
