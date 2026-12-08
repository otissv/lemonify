import {
  ProtoWriter,
  WireType,
  fieldsOf,
  textOf,
  varintsOf,
} from './onnx-proto.ts'
import type { ProtoField } from './onnx-proto.ts'

/**
 * Reads and rewrites an ONNX model's main graph. WebGPU lets one shader
 * write to only so many buffers, and ONNX Runtime's WebGPU Split writes
 * every part from one shader, so a Split into more parts than that fails
 * when it runs (BiRefNet's decoder splits into 16 and 32). ONNX Runtime
 * cannot be given a higher limit from Node, and running those nodes on the
 * CPU instead runs the browser out of memory, so such a Split is rewritten
 * as a Split into groups and a Split of each group: the same parts, from
 * shaders that each stay inside the limit. Nothing else in the model is
 * touched.
 */

/** WebGPU's default storage buffers per shader (16), less the one a Split reads. */
export const WEBGPU_MAX_SPLIT_OUTPUTS = 15

const MODEL_GRAPH = 7
const GRAPH_NODE = 1
const GRAPH_INITIALIZER = 5
const NODE_INPUT = 1
const NODE_OUTPUT = 2
const NODE_NAME = 3
const NODE_OP = 4
const NODE_ATTRIBUTE = 5
const ATTRIBUTE_TENSOR = 5
const TENSOR_DIMS = 1
const TENSOR_DATA_TYPE = 2
const TENSOR_INT64_DATA = 7
const TENSOR_NAME = 8
const TENSOR_RAW_DATA = 9
const INT64 = 7
const INT64_BYTES = 8
const SPLIT_SIZES_INPUT = 1

/** A model graph that cannot be rewritten for WebGPU. */
export class OnnxGraphError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'OnnxGraphError'
  }
}

export interface OnnxGraphNode {
  name: string
  op: string
  inputs: number
  outputs: number
}

interface ParsedNode {
  field: ProtoField
  name: string
  op: string
  inputs: string[]
  outputs: string[]
  attributes: ProtoField[]
}

function nodeOf(bytes: Uint8Array, field: ProtoField): ParsedNode {
  const node: ParsedNode = {
    field,
    name: '',
    op: '',
    inputs: [],
    outputs: [],
    attributes: [],
  }
  for (const part of fieldsOf(bytes, field.start, field.end)) {
    if (part.field === NODE_INPUT) node.inputs.push(textOf(bytes, part))
    else if (part.field === NODE_OUTPUT) node.outputs.push(textOf(bytes, part))
    else if (part.field === NODE_NAME) node.name = textOf(bytes, part)
    else if (part.field === NODE_OP) node.op = textOf(bytes, part)
    else if (part.field === NODE_ATTRIBUTE) node.attributes.push(part)
  }
  return node
}

function graphField(model: Uint8Array): ProtoField {
  for (const field of fieldsOf(model))
    if (field.field === MODEL_GRAPH && field.wire === WireType.Bytes)
      return field
  throw new OnnxGraphError('The model has no graph.')
}

/** The nodes of a model's main graph, with how many tensors each reads and writes. */
export function onnxGraphNodes(model: Uint8Array): OnnxGraphNode[] {
  const graph = graphField(model)
  const nodes: OnnxGraphNode[] = []
  for (const field of fieldsOf(model, graph.start, graph.end)) {
    if (field.field !== GRAPH_NODE) continue
    const node = nodeOf(model, field)
    nodes.push({
      name: node.name,
      op: node.op,
      inputs: node.inputs.filter((input) => input !== '').length,
      outputs: node.outputs.length,
    })
  }
  return nodes
}

/** The int64 values of a TensorProto, from its raw bytes or its int64 list. */
function int64Values(
  bytes: Uint8Array,
  tensor: ProtoField,
): number[] | undefined {
  let dataType = 0
  const values: number[] = []
  for (const part of fieldsOf(bytes, tensor.start, tensor.end)) {
    if (part.field === TENSOR_DATA_TYPE) dataType = part.value
    else if (part.field === TENSOR_INT64_DATA)
      values.push(...varintsOf(bytes, part))
    else if (part.field === TENSOR_RAW_DATA) {
      const view = new DataView(
        bytes.buffer,
        bytes.byteOffset + part.start,
        part.end - part.start,
      )
      for (let at = 0; at + INT64_BYTES <= view.byteLength; at += INT64_BYTES)
        values.push(Number(view.getBigInt64(at, true)))
    }
  }
  return dataType === INT64 ? values : undefined
}

function tensorName(bytes: Uint8Array, tensor: ProtoField): string {
  for (const part of fieldsOf(bytes, tensor.start, tensor.end))
    if (part.field === TENSOR_NAME) return textOf(bytes, part)
  return ''
}

/** Every int64 tensor known before the model runs: its initializers and the values of its Constant nodes, by name. */
function constantInt64s(
  bytes: Uint8Array,
  graph: ProtoField[],
): Map<string, number[]> {
  const known = new Map<string, number[]>()
  for (const field of graph) {
    if (field.field === GRAPH_INITIALIZER) {
      const values = int64Values(bytes, field)
      if (values !== undefined) known.set(tensorName(bytes, field), values)
      continue
    }
    if (field.field !== GRAPH_NODE) continue
    const node = nodeOf(bytes, field)
    const [output] = node.outputs
    if (node.op !== 'Constant' || output === undefined) continue
    for (const attribute of node.attributes)
      for (const part of fieldsOf(bytes, attribute.start, attribute.end))
        if (part.field === ATTRIBUTE_TENSOR) {
          const values = int64Values(bytes, part)
          if (values !== undefined) known.set(output, values)
        }
  }
  return known
}

function int64Initializer(
  name: string,
  values: ReadonlyArray<number>,
): Uint8Array {
  const raw = new Uint8Array(values.length * INT64_BYTES)
  const view = new DataView(raw.buffer)
  for (const [index, value] of values.entries())
    view.setBigInt64(index * INT64_BYTES, BigInt(value), true)
  return new ProtoWriter()
    .varint(TENSOR_DIMS, values.length)
    .varint(TENSOR_DATA_TYPE, INT64)
    .text(TENSOR_NAME, name)
    .bytes(TENSOR_RAW_DATA, raw)
    .finish()
}

function nodeBytes(
  model: Uint8Array,
  op: string,
  name: string,
  inputs: ReadonlyArray<string>,
  outputs: ReadonlyArray<string>,
  attributes: ReadonlyArray<ProtoField>,
): Uint8Array {
  const node = new ProtoWriter()
  for (const input of inputs) node.text(NODE_INPUT, input)
  for (const output of outputs) node.text(NODE_OUTPUT, output)
  node.text(NODE_NAME, name).text(NODE_OP, op)
  for (const attribute of attributes) node.copy(model, attribute)
  return node.finish()
}

function groupsOf<T>(items: ReadonlyArray<T>, size: number): T[][] {
  const groups: T[][] = []
  for (let at = 0; at < items.length; at += size)
    groups.push(items.slice(at, at + size))
  return groups
}

interface Rewritten {
  nodes: Uint8Array[]
  initializers: Uint8Array[]
}

/** A Split into groups of at most `maxOutputs` parts, then a Split of each group, or an Identity for a group of one. */
function narrowSplit(
  model: Uint8Array,
  split: ParsedNode,
  sizes: ReadonlyArray<number>,
  maxOutputs: number,
): Rewritten {
  const indices = split.outputs.map((_, index) => index)
  const groups = groupsOf(indices, maxOutputs)
  if (groups.length > maxOutputs)
    throw new OnnxGraphError(
      `Split "${split.name}" has too many parts to narrow.`,
    )
  const [source] = split.inputs
  if (source === undefined)
    throw new OnnxGraphError(`Split "${split.name}" has no input.`)
  const base = `${split.name}/narrow`
  const outerSizes: number[] = []
  const parts: string[] = []
  for (const [index, group] of groups.entries()) {
    let total = 0
    for (const at of group) total += sizes[at] ?? 0
    outerSizes.push(total)
    parts.push(`${base}/part_${index}`)
  }
  const rewritten: Rewritten = {
    nodes: [
      nodeBytes(
        model,
        'Split',
        base,
        [source, `${base}/sizes`],
        parts,
        split.attributes,
      ),
    ],
    initializers: [int64Initializer(`${base}/sizes`, outerSizes)],
  }
  for (const [index, group] of groups.entries()) {
    const part = parts[index] ?? ''
    const outputs = group.map((at) => split.outputs[at] ?? '')
    if (group.length === 1) {
      rewritten.nodes.push(
        nodeBytes(model, 'Identity', `${base}/${index}`, [part], outputs, []),
      )
      continue
    }
    const groupSizes = group.map((at) => sizes[at] ?? 0)
    rewritten.nodes.push(
      nodeBytes(
        model,
        'Split',
        `${base}/${index}`,
        [part, `${base}/sizes_${index}`],
        outputs,
        split.attributes,
      ),
    )
    rewritten.initializers.push(
      int64Initializer(`${base}/sizes_${index}`, groupSizes),
    )
  }
  return rewritten
}

function sizesOf(split: ParsedNode, known: Map<string, number[]>): number[] {
  const name = split.inputs[SPLIT_SIZES_INPUT]
  const sizes = name === undefined ? undefined : known.get(name)
  if (sizes === undefined || sizes.length !== split.outputs.length)
    throw new OnnxGraphError(
      `Split "${split.name}" has sizes that are only known when it runs, so it cannot be narrowed for WebGPU.`,
    )
  return sizes
}

/**
 * The model with every Split into more than `maxOutputs` parts rewritten
 * as narrower Splits that give the same parts; the same bytes when it has
 * none.
 */
export function narrowWideSplits(
  model: Uint8Array,
  maxOutputs: number,
): Uint8Array {
  const graph = graphField(model)
  const fields = fieldsOf(model, graph.start, graph.end)
  const wide: ParsedNode[] = []
  for (const field of fields) {
    if (field.field !== GRAPH_NODE) continue
    const node = nodeOf(model, field)
    if (node.op === 'Split' && node.outputs.length > maxOutputs) wide.push(node)
  }
  if (wide.length === 0) return model
  const known = constantInt64s(model, fields)
  const replaced = new Map<number, Rewritten>()
  for (const split of wide)
    replaced.set(
      split.field.rawStart,
      narrowSplit(model, split, sizesOf(split, known), maxOutputs),
    )
  const newGraph = new ProtoWriter()
  const initializers: Uint8Array[] = []
  for (const field of fields) {
    const rewritten = replaced.get(field.rawStart)
    if (rewritten === undefined) {
      newGraph.copy(model, field)
      continue
    }
    for (const node of rewritten.nodes) newGraph.bytes(GRAPH_NODE, node)
    initializers.push(...rewritten.initializers)
  }
  for (const initializer of initializers)
    newGraph.bytes(GRAPH_INITIALIZER, initializer)
  const out = new ProtoWriter()
  for (const field of fieldsOf(model)) {
    if (field.rawStart === graph.rawStart)
      out.bytes(MODEL_GRAPH, newGraph.finish())
    else out.copy(model, field)
  }
  return out.finish()
}
