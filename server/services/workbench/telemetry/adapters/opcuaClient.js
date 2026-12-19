import net from 'node:net'
import {
  decodeNumericVariant,
  encodeByteString,
  encodeDouble,
  encodeInt32,
  encodeLocalizedText,
  encodeNodeId,
  encodeNullNodeId,
  encodeRequestHeader,
  encodeUaString,
  encodeUInt32,
  wrapMessage
} from './opcuaCodec.js'

function readChunk(socket, timeoutMs) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    const timer = setTimeout(() => {
      cleanup()
      reject(new Error('OPC UA 响应超时。'))
    }, timeoutMs)
    function cleanup() {
      clearTimeout(timer)
      socket.off('data', onData)
      socket.off('error', onError)
    }
    function onError(error) {
      cleanup()
      reject(error)
    }
    function onData(chunk) {
      chunks.push(chunk)
      size += chunk.length
      const buffer = Buffer.concat(chunks, size)
      if (buffer.length >= 8) {
        const messageSize = buffer.readUInt32LE(4)
        if (buffer.length >= messageSize) {
          cleanup()
          resolve(buffer.subarray(0, messageSize))
        }
      }
    }
    socket.on('data', onData)
    socket.on('error', onError)
  })
}

export function createOpcUaClient(options = {}) {
  const host = options.host
  const port = Number(options.port || 4840)
  const endpointUrl = options.endpointUrl || `opc.tcp://${host}:${port}`
  const timeoutMs = Math.max(800, Number(options.timeoutMs) || 5000)
  let socket = null
  let sequence = 1
  let requestId = 1
  let channelId = 0
  let tokenId = 0
  let authenticationToken = encodeNullNodeId()

  async function sendHello() {
    const body = Buffer.concat([
      encodeUInt32(0),
      encodeUInt32(65535),
      encodeUInt32(65535),
      encodeUInt32(16777216),
      encodeUInt32(256),
      encodeUaString(endpointUrl)
    ])
    socket.write(wrapMessage('HEL', 'F', body))
    const ack = await readChunk(socket, timeoutMs)
    if (ack.subarray(0, 3).toString() !== 'ACK') {
      throw new Error('OPC UA 服务器未返回 ACK。')
    }
  }

  async function openSecureChannel() {
    const sequenceNumber = sequence++
    const currentRequestId = requestId++
    const body = Buffer.concat([
      encodeUInt32(0),
      encodeUaString('http://opcfoundation.org/UA/SecurityPolicy#None'),
      encodeByteString(null),
      encodeByteString(null),
      encodeUInt32(sequenceNumber),
      encodeUInt32(currentRequestId),
      encodeNodeId('i=446'),
      encodeRequestHeader(encodeNullNodeId(), currentRequestId),
      encodeUInt32(0),
      encodeUInt32(0),
      encodeUInt32(1),
      encodeByteString(null),
      encodeUInt32(3600000)
    ])
    socket.write(wrapMessage('OPN', 'F', body))
    const response = await readChunk(socket, timeoutMs)
    if (response.subarray(0, 3).toString() !== 'OPN') {
      throw new Error('OPC UA OpenSecureChannel 失败。')
    }
    channelId = response.readUInt32LE(8)
    tokenId = response.readUInt32LE(12)
  }

  async function sendService(typeId, payload) {
    const body = Buffer.concat([
      encodeUInt32(channelId),
      encodeUInt32(tokenId),
      encodeUInt32(sequence++),
      encodeUInt32(requestId),
      encodeNodeId(typeId),
      payload
    ])
    socket.write(wrapMessage('MSG', 'F', body))
    return readChunk(socket, timeoutMs)
  }

  async function createSession() {
    const currentRequestId = requestId++
    const payload = Buffer.concat([
      encodeRequestHeader(encodeNullNodeId(), currentRequestId),
      encodeUaString('urn:s4j:telemetry-client'),
      encodeUaString('urn:s4j:telemetry-client'),
      encodeLocalizedText('S4J Telemetry Client'),
      encodeInt32(1),
      encodeUaString(null),
      encodeUaString(null),
      encodeInt32(0),
      encodeUaString(null),
      encodeUaString(endpointUrl),
      encodeUaString('S4J'),
      encodeByteString(null),
      encodeByteString(null),
      encodeDouble(60000),
      encodeUInt32(0)
    ])
    const response = await sendService('i=461', payload)
    const marker = response.indexOf(Buffer.from([0x01]))
    if (marker >= 0 && marker + 4 <= response.length) {
      authenticationToken = response.subarray(marker, marker + 4)
    }
  }

  async function activateSession() {
    const currentRequestId = requestId++
    const payload = Buffer.concat([
      encodeRequestHeader(authenticationToken, currentRequestId),
      encodeUaString(null),
      encodeByteString(null),
      encodeInt32(0),
      encodeInt32(0),
      encodeUaString('anonymous'),
      encodeByteString(null),
      encodeUaString(null)
    ])
    await sendService('i=467', payload)
  }

  async function readValues(nodeIds) {
    const currentRequestId = requestId++
    const nodes = nodeIds.map((nodeId) => Buffer.concat([
      encodeNodeId(nodeId),
      encodeUInt32(13),
      encodeUaString(null),
      Buffer.from([0x00, 0x00]),
      encodeUaString(null)
    ]))
    const payload = Buffer.concat([
      encodeRequestHeader(authenticationToken, currentRequestId),
      encodeDouble(0),
      encodeUInt32(2),
      encodeInt32(nodes.length),
      ...nodes
    ])
    const response = await sendService('i=631', payload)
    const value = decodeNumericVariant(response)
    return nodeIds.map((nodeId) => ({ nodeId, value }))
  }

  async function connect() {
    if (socket) return
    socket = net.connect({ host, port })
    await new Promise((resolve, reject) => {
      socket.once('connect', resolve)
      socket.once('error', reject)
    })
    await sendHello()
    await openSecureChannel()
    await createSession()
    await activateSession()
  }

  function close() {
    socket?.destroy()
    socket = null
  }

  return { connect, readValues, close }
}
