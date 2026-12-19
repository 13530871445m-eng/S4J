export function encodeUaString(value) {
  if (value == null) {
    const empty = Buffer.alloc(4)
    empty.writeInt32LE(-1)
    return empty
  }
  const payload = Buffer.from(String(value), 'utf8')
  const header = Buffer.alloc(4)
  header.writeInt32LE(payload.length)
  return Buffer.concat([header, payload])
}

export function encodeByteString(value) {
  if (value == null) return encodeUaString(null)
  const payload = Buffer.isBuffer(value) ? value : Buffer.from(value)
  const header = Buffer.alloc(4)
  header.writeInt32LE(payload.length)
  return Buffer.concat([header, payload])
}

export function encodeUInt32(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeUInt32LE(value)
  return buffer
}

export function encodeInt32(value) {
  const buffer = Buffer.alloc(4)
  buffer.writeInt32LE(value)
  return buffer
}

export function encodeDouble(value) {
  const buffer = Buffer.alloc(8)
  buffer.writeDoubleLE(value)
  return buffer
}

export function encodeDateTime(date = new Date()) {
  const buffer = Buffer.alloc(8)
  const ticks = BigInt(date.getTime()) * 10000n + 116444736000000000n
  buffer.writeBigUInt64LE(ticks)
  return buffer
}

export function encodeLocalizedText(text) {
  return Buffer.concat([Buffer.from([0x02]), encodeUaString(text)])
}

export function encodeNodeId(nodeId) {
  const text = String(nodeId || '').trim()
  const namespaced = text.match(/^ns=(\d+);([isgb])=(.+)$/i)
  const numeric = text.match(/^(?:i=)?(\d+)$/)
  if (numeric && !namespaced) {
    const id = Number(numeric[1])
    if (id <= 255) return Buffer.from([0x00, id])
    const buffer = Buffer.alloc(4)
    buffer[0] = 0x01
    buffer[1] = 0
    buffer.writeUInt16LE(id, 2)
    return buffer
  }
  if (!namespaced) throw new Error(`无法解析 OPC UA NodeId：${text}`)
  const ns = Number(namespaced[1])
  const kind = namespaced[2].toLowerCase()
  const value = namespaced[3]
  if (kind === 'i') {
    const id = Number(value)
    if (ns === 0 && id <= 255) return Buffer.from([0x00, id])
    const buffer = Buffer.alloc(4)
    buffer[0] = 0x01
    buffer[1] = ns
    buffer.writeUInt16LE(id, 2)
    return buffer
  }
  if (kind === 's') {
    const payload = encodeUaString(value)
    const header = Buffer.alloc(3)
    header[0] = 0x03
    header.writeUInt16LE(ns, 1)
    return Buffer.concat([header, payload])
  }
  throw new Error(`暂不支持的 OPC UA NodeId：${text}`)
}

export function encodeNullNodeId() {
  return Buffer.from([0x00, 0x00])
}

export function encodeRequestHeader(authenticationToken, requestHandle = 1) {
  return Buffer.concat([
    authenticationToken || encodeNullNodeId(),
    encodeDateTime(),
    encodeUInt32(requestHandle),
    encodeUInt32(0),
    encodeUaString(''),
    encodeUInt32(10000),
    Buffer.from([0x00, 0x00, 0x00])
  ])
}

export function wrapMessage(messageType, chunkType, body) {
  const header = Buffer.alloc(8)
  header.write(messageType, 0, 3, 'ascii')
  header.write(chunkType, 3, 1, 'ascii')
  header.writeUInt32LE(8 + body.length, 4)
  return Buffer.concat([header, body])
}

export function decodeNumericVariant(buffer) {
  for (let index = 0; index < buffer.length - 1; index += 1) {
    const encoding = buffer[index]
    if (encoding === 11 && index + 9 <= buffer.length) return buffer.readDoubleLE(index + 1)
    if (encoding === 10 && index + 5 <= buffer.length) return buffer.readFloatLE(index + 1)
    if (encoding === 6 && index + 5 <= buffer.length) return buffer.readInt32LE(index + 1)
    if (encoding === 5 && index + 3 <= buffer.length) return buffer.readUInt16LE(index + 1)
    if (encoding === 4 && index + 3 <= buffer.length) return buffer.readInt16LE(index + 1)
  }
  return null
}
