/**
 * Just enough protobuf to read an ONNX model's graph and write a changed
 * copy of it: fields are read with where they lie in the bytes, so anything
 * not changed is copied as it is.
 */

export enum WireType {
  Varint = 0,
  Fixed64 = 1,
  Bytes = 2,
  Fixed32 = 5,
}

const FIXED64_BYTES = 8
const FIXED32_BYTES = 4
const VARINT_PAYLOAD = 0x7f
const VARINT_MORE = 0x80
const VARINT_BASE = 128
const FIELD_SHIFT = 8

/** A protobuf message that could not be read. */
export class ProtoReadError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'ProtoReadError'
  }
}

/** One field: its number and wire type, its value for a varint, where its payload lies for bytes, and where the whole field lies. */
export interface ProtoField {
  field: number
  wire: WireType
  value: number
  start: number
  end: number
  rawStart: number
  rawEnd: number
}

export function readVarint(bytes: Uint8Array, at: number): [number, number] {
  let value = 0
  let scale = 1
  let position = at
  for (;;) {
    if (position >= bytes.length)
      throw new ProtoReadError('A varint runs past the end of the message.')
    const byte = bytes[position] ?? 0
    position += 1
    value += (byte & VARINT_PAYLOAD) * scale
    if ((byte & VARINT_MORE) === 0) return [value, position]
    scale *= VARINT_BASE
  }
}

function fieldAt(bytes: Uint8Array, at: number): ProtoField {
  const [key, afterKey] = readVarint(bytes, at)
  const field = Math.floor(key / FIELD_SHIFT)
  const wire = key % FIELD_SHIFT
  if (wire === WireType.Varint) {
    const [value, end] = readVarint(bytes, afterKey)
    return {
      field,
      wire,
      value,
      start: afterKey,
      end,
      rawStart: at,
      rawEnd: end,
    }
  }
  if (wire === WireType.Fixed64 || wire === WireType.Fixed32) {
    const end =
      afterKey + (wire === WireType.Fixed64 ? FIXED64_BYTES : FIXED32_BYTES)
    return {
      field,
      wire,
      value: 0,
      start: afterKey,
      end,
      rawStart: at,
      rawEnd: end,
    }
  }
  if (wire === WireType.Bytes) {
    const [length, start] = readVarint(bytes, afterKey)
    const end = start + length
    if (end > bytes.length)
      throw new ProtoReadError('A field runs past the end of the message.')
    return { field, wire, value: length, start, end, rawStart: at, rawEnd: end }
  }
  throw new ProtoReadError(`Unknown protobuf wire type ${wire}.`)
}

/** The fields of the message that lies between `start` and `end`, in order. */
export function fieldsOf(
  bytes: Uint8Array,
  start = 0,
  end = bytes.length,
): ProtoField[] {
  const fields: ProtoField[] = []
  let at = start
  while (at < end) {
    const field = fieldAt(bytes, at)
    fields.push(field)
    at = field.rawEnd
  }
  return fields
}

/** The values of a repeated varint field, packed or not. */
export function varintsOf(bytes: Uint8Array, field: ProtoField): number[] {
  if (field.wire === WireType.Varint) return [field.value]
  const values: number[] = []
  let at = field.start
  while (at < field.end) {
    const [value, next] = readVarint(bytes, at)
    values.push(value)
    at = next
  }
  return values
}

export function textOf(bytes: Uint8Array, field: ProtoField): string {
  return new TextDecoder().decode(bytes.subarray(field.start, field.end))
}

/** Builds a message from fields written in order. */
export class ProtoWriter {
  readonly #chunks: Uint8Array[] = []
  #length = 0

  #push(chunk: Uint8Array): void {
    this.#chunks.push(chunk)
    this.#length += chunk.length
  }

  #varint(value: number): void {
    const out: number[] = []
    let rest = value
    while (rest >= VARINT_MORE) {
      out.push((rest % VARINT_BASE) | VARINT_MORE)
      rest = Math.floor(rest / VARINT_BASE)
    }
    out.push(rest)
    this.#push(Uint8Array.from(out))
  }

  varint(field: number, value: number): this {
    this.#varint(field * FIELD_SHIFT + WireType.Varint)
    this.#varint(value)
    return this
  }

  bytes(field: number, value: Uint8Array): this {
    this.#varint(field * FIELD_SHIFT + WireType.Bytes)
    this.#varint(value.length)
    this.#push(value)
    return this
  }

  text(field: number, value: string): this {
    return this.bytes(field, new TextEncoder().encode(value))
  }

  /** Copies a field read from another message as it is. */
  copy(bytes: Uint8Array, field: ProtoField): this {
    this.#push(bytes.subarray(field.rawStart, field.rawEnd))
    return this
  }

  finish(): Uint8Array {
    const out = new Uint8Array(this.#length)
    let at = 0
    for (const chunk of this.#chunks) {
      out.set(chunk, at)
      at += chunk.length
    }
    return out
  }
}
