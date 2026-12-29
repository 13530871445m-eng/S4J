import { deflateSync } from 'node:zlib'

function crc32(buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit += 1) crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0)
  }
  return (crc ^ 0xffffffff) >>> 0
}

function chunk(type, data) {
  const typeBuffer = Buffer.from(type)
  const length = Buffer.alloc(4)
  length.writeUInt32BE(data.length)
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(Buffer.concat([typeBuffer, data])))
  return Buffer.concat([length, typeBuffer, data, crc])
}

function setPixel(pixels, width, height, x, y, color) {
  if (x < 0 || y < 0 || x >= width || y >= height) return
  const offset = (y * width + x) * 3
  pixels[offset] = color[0]
  pixels[offset + 1] = color[1]
  pixels[offset + 2] = color[2]
}

function drawLine(pixels, width, height, x0, y0, x1, y1, color) {
  let x = Math.round(x0)
  let y = Math.round(y0)
  const targetX = Math.round(x1)
  const targetY = Math.round(y1)
  const dx = Math.abs(targetX - x)
  const dy = Math.abs(targetY - y)
  const sx = x < targetX ? 1 : -1
  const sy = y < targetY ? 1 : -1
  let err = dx - dy
  while (true) {
    setPixel(pixels, width, height, x, y, color)
    if (x === targetX && y === targetY) break
    const e2 = 2 * err
    if (e2 > -dy) { err -= dy; x += sx }
    if (e2 < dx) { err += dx; y += sy }
  }
}

export function renderConcentrationPng({ series = [], events = [], width = 960, height = 420 } = {}) {
  const pixels = Buffer.alloc(width * height * 3, 255)
  const pad = { left: 56, right: 24, top: 24, bottom: 36 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom
  for (let x = pad.left; x <= pad.left + plotW; x += 1) setPixel(pixels, width, height, x, pad.top + plotH, [180, 190, 196])
  for (let y = pad.top; y <= pad.top + plotH; y += 1) setPixel(pixels, width, height, pad.left, y, [180, 190, 196])
  const times = series.map((item) => Number(item.timeSeconds) || 0)
  const maxT = Math.max(1, ...times)
  const maxPpm = Math.max(1, ...series.flatMap((item) => [Number(item.cabinetPpm) || 0, Number(item.roomPpm) || 0]))
  const project = (time, ppm) => [
    pad.left + (Number(time) / maxT) * plotW,
    pad.top + plotH - (Number(ppm) / maxPpm) * plotH
  ]
  for (let index = 1; index < series.length; index += 1) {
    const [x0, y0] = project(series[index - 1].timeSeconds, series[index - 1].cabinetPpm)
    const [x1, y1] = project(series[index].timeSeconds, series[index].cabinetPpm)
    drawLine(pixels, width, height, x0, y0, x1, y1, [15, 76, 92])
    const [rx0, ry0] = project(series[index - 1].timeSeconds, series[index - 1].roomPpm)
    const [rx1, ry1] = project(series[index].timeSeconds, series[index].roomPpm)
    drawLine(pixels, width, height, rx0, ry0, rx1, ry1, [36, 99, 168])
  }
  for (const event of events) {
    const [x] = project(event.timeSeconds, 0)
    drawLine(pixels, width, height, x, pad.top, x, pad.top + plotH, [180, 83, 9])
  }
  const raw = Buffer.alloc((width * 3 + 1) * height)
  for (let y = 0; y < height; y += 1) {
    raw[y * (width * 3 + 1)] = 0
    pixels.copy(raw, y * (width * 3 + 1) + 1, y * width * 3, (y + 1) * width * 3)
  }
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(width, 0)
  ihdr.writeUInt32BE(height, 4)
  ihdr[8] = 8
  ihdr[9] = 2
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0))
  ])
}

export function seriesFromRun(run) {
  const concentration = run?.result?.concentration || {}
  return (concentration.timeSeconds || []).map((time, index) => ({
    timeSeconds: time,
    cabinetPpm: concentration.cabinetPpm?.[index] || 0,
    roomPpm: concentration.roomPpm?.[index] || 0
  }))
}
