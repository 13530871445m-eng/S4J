import net from 'node:net'

function encodeRemainingLength(length) {
  const bytes = []
  let value = length
  do {
    let encoded = value % 128
    value = Math.floor(value / 128)
    if (value > 0) encoded |= 128
    bytes.push(encoded)
  } while (value > 0)
  return Buffer.from(bytes)
}

function encodeString(value) {
  const payload = Buffer.from(String(value), 'utf8')
  const header = Buffer.alloc(2)
  header.writeUInt16BE(payload.length)
  return Buffer.concat([header, payload])
}

function decodeRemainingLength(buffer, offset) {
  let multiplier = 1
  let value = 0
  let consumed = 0
  while (consumed < 4) {
    if (offset + consumed >= buffer.length) return null
    const encoded = buffer[offset + consumed]
    consumed += 1
    value += (encoded & 127) * multiplier
    if ((encoded & 128) === 0) return { value, consumed }
    multiplier *= 128
  }
  throw new Error('MQTT remaining length is invalid.')
}

function packet(type, payload) {
  return Buffer.concat([Buffer.from([type]), encodeRemainingLength(payload.length), payload])
}

export function createMqttClient(options = {}) {
  const host = options.host
  const port = Number(options.port || 1883)
  const topic = options.topic || 's4j/telemetry'
  const clientId = options.clientId || `s4j-${Date.now()}`
  const timeoutMs = Math.max(500, Number(options.timeoutMs) || 4000)
  let socket = null
  let connected = false
  let lastPayload = null
  let buffer = Buffer.alloc(0)

  function waitFor(predicate, label) {
    return new Promise((resolve, reject) => {
      const started = Date.now()
      const timer = setInterval(() => {
        if (predicate()) {
          clearInterval(timer)
          resolve()
        } else if (Date.now() - started > timeoutMs) {
          clearInterval(timer)
          reject(new Error(`MQTT ${label} 超时。`))
        }
      }, 20)
    })
  }

  function handlePacket(header, payload) {
    const type = header >> 4
    if (type === 2) {
      connected = payload.length >= 2 && payload[1] === 0
      return
    }
    if (type === 3) {
      const topicLength = payload.readUInt16BE(0)
      const qos = (header >> 1) & 0x03
      const messageOffset = 2 + topicLength + (qos > 0 ? 2 : 0)
      lastPayload = payload.subarray(messageOffset).toString('utf8')
    }
  }

  function onData(chunk) {
    buffer = Buffer.concat([buffer, chunk])
    while (buffer.length >= 2) {
      const decoded = decodeRemainingLength(buffer, 1)
      if (!decoded) return
      const total = 1 + decoded.consumed + decoded.value
      if (buffer.length < total) return
      handlePacket(buffer[0], buffer.subarray(1 + decoded.consumed, total))
      buffer = buffer.subarray(total)
    }
  }

  async function connect() {
    if (socket && connected) return
    await new Promise((resolve, reject) => {
      socket = net.connect({ host, port })
      socket.setTimeout(timeoutMs)
      socket.once('connect', resolve)
      socket.once('error', reject)
      socket.once('timeout', () => reject(new Error('MQTT 连接超时。')))
    })
    socket.on('data', onData)
    const flags = 0x02
    const variable = Buffer.concat([
      encodeString('MQTT'),
      Buffer.from([4, flags, 0, 30]),
      encodeString(clientId)
    ])
    socket.write(packet(0x10, variable))
    await waitFor(() => connected, 'CONNACK')
    const subscribe = Buffer.concat([
      Buffer.from([0, 1]),
      encodeString(topic),
      Buffer.from([0])
    ])
    socket.write(packet(0x82, subscribe))
    await waitFor(() => lastPayload != null, 'PUBLISH')
  }

  async function readPayload() {
    await connect()
    if (lastPayload == null) throw new Error('MQTT 主题尚未收到遥测报文。')
    return lastPayload
  }

  function close() {
    connected = false
    socket?.destroy()
    socket = null
  }

  return { connect, readPayload, close, get connected() { return connected } }
}
