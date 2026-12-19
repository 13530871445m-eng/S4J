import net from 'node:net'

export function createModbusClient(options = {}) {
  const host = options.host
  const port = Number(options.port || 502)
  const unitId = Number(options.unitId || 1)
  const timeoutMs = Math.max(500, Number(options.timeoutMs) || 4000)
  let transactionId = 1

  function request(pdu) {
    return new Promise((resolve, reject) => {
      const socket = net.connect({ host, port })
      const chunks = []
      const header = Buffer.alloc(7)
      header.writeUInt16BE(transactionId++ & 0xffff, 0)
      header.writeUInt16BE(0, 2)
      header.writeUInt16BE(pdu.length + 1, 4)
      header.writeUInt8(unitId, 6)
      const frame = Buffer.concat([header, pdu])
      const timer = setTimeout(() => {
        socket.destroy()
        reject(new Error('Modbus TCP 请求超时。'))
      }, timeoutMs)
      socket.once('error', (error) => {
        clearTimeout(timer)
        reject(error)
      })
      socket.on('data', (chunk) => chunks.push(chunk))
      socket.on('close', () => {
        clearTimeout(timer)
        const buffer = Buffer.concat(chunks)
        if (buffer.length < 9) {
          reject(new Error('Modbus TCP 响应过短。'))
          return
        }
        const length = buffer.readUInt16BE(4)
        const body = buffer.subarray(7, 6 + length)
        if (body[0] & 0x80) {
          reject(new Error(`Modbus 异常码 ${body[1]}`))
          return
        }
        resolve(body)
      })
      socket.once('connect', () => socket.end(frame))
    })
  }

  async function readRegisters({ address = 0, quantity = 1, input = false } = {}) {
    const pdu = Buffer.alloc(5)
    pdu.writeUInt8(input ? 4 : 3, 0)
    pdu.writeUInt16BE(address, 1)
    pdu.writeUInt16BE(quantity, 3)
    const body = await request(pdu)
    const byteCount = body[1]
    const registers = []
    for (let offset = 0; offset < byteCount; offset += 2) {
      registers.push(body.readUInt16BE(2 + offset))
    }
    return registers
  }

  return { readRegisters }
}
