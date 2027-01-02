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

const GLYPHS = {
  '0': ['01110', '10001', '10011', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00010', '00100', '01000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['00110', '01000', '10000', '11110', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00010', '01100'],
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01110', '10001', '10000', '10000', '10000', '10001', '01110'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01110', '10001', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '00010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '10101', '01010'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '.': ['00000', '00000', '00000', '00000', '00000', '01100', '01100'],
  '-': ['00000', '00000', '00000', '11111', '00000', '00000', '00000'],
  ':': ['00000', '01100', '01100', '00000', '01100', '01100', '00000'],
  '/': ['00001', '00010', '00010', '00100', '01000', '01000', '10000'],
  '=': ['00000', '00000', '11111', '00000', '11111', '00000', '00000'],
  '%': ['11000', '11001', '00010', '00100', '01000', '10011', '00011'],
  ' ': ['00000', '00000', '00000', '00000', '00000', '00000', '00000']
}

function drawText(pixels, width, height, x, y, value, color, scale = 2) {
  let cursor = Math.round(x)
  for (const char of String(value ?? '').toUpperCase()) {
    const glyph = GLYPHS[char] || GLYPHS[' ']
    for (let row = 0; row < 7; row += 1) {
      for (let col = 0; col < 5; col += 1) {
        if (glyph[row][col] !== '1') continue
        for (let dy = 0; dy < scale; dy += 1) {
          for (let dx = 0; dx < scale; dx += 1) {
            setPixel(pixels, width, height, cursor + col * scale + dx, Math.round(y) + row * scale + dy, color)
          }
        }
      }
    }
    cursor += 6 * scale
  }
  return cursor
}

function tickText(value) {
  if (!Number.isFinite(value)) return '0'
  if (Math.abs(value) >= 100) return value.toFixed(0)
  if (Math.abs(value) >= 10) return value.toFixed(1)
  return value.toFixed(2)
}

export function renderConcentrationPng({ series = [], events = [], width = 960, height = 420 } = {}) {
  const pixels = Buffer.alloc(width * height * 3, 255)
  const pad = { left: 64, right: 24, top: 34, bottom: 40 }
  const plotW = width - pad.left - pad.right
  const plotH = height - pad.top - pad.bottom
  const axisColor = [120, 132, 140]
  const tickColor = [90, 100, 108]
  for (let x = pad.left; x <= pad.left + plotW; x += 1) setPixel(pixels, width, height, x, pad.top + plotH, axisColor)
  for (let y = pad.top; y <= pad.top + plotH; y += 1) setPixel(pixels, width, height, pad.left, y, axisColor)
  const times = series.map((item) => Number(item.timeSeconds) || 0)
  const maxT = Math.max(1, ...times)
  const maxPpm = Math.max(1, ...series.flatMap((item) => [Number(item.cabinetPpm) || 0, Number(item.roomPpm) || 0]))
  const project = (time, ppm) => [
    pad.left + (Number(time) / maxT) * plotW,
    pad.top + plotH - (Number(ppm) / maxPpm) * plotH
  ]
  // Axis ticks + labels: y (ppm) and x (seconds).
  drawText(pixels, width, height, 6, 8, 'PPM', tickColor, 2)
  for (const fraction of [0, 0.5, 1]) {
    const ppm = maxPpm * fraction
    const y = pad.top + plotH - fraction * plotH
    drawLine(pixels, width, height, pad.left - 4, y, pad.left, y, tickColor)
    if (fraction > 0) {
      for (let x = pad.left; x <= pad.left + plotW; x += 6) setPixel(pixels, width, height, x, Math.round(y), [226, 231, 234])
    }
    const label = tickText(ppm)
    drawText(pixels, width, height, Math.max(2, pad.left - 8 - label.length * 10), y - 7, label, tickColor, 1)
  }
  for (const fraction of [0, 0.5, 1]) {
    const x = pad.left + fraction * plotW
    drawLine(pixels, width, height, x, pad.top + plotH, x, pad.top + plotH + 4, tickColor)
    for (let y = pad.top; y <= pad.top + plotH; y += 6) setPixel(pixels, width, height, Math.round(x), y, [226, 231, 234])
    const label = `${tickText(maxT * fraction)}S`
    const labelX = Math.min(Math.max(2, x - label.length * 3), width - label.length * 6 - 2)
    drawText(pixels, width, height, labelX, pad.top + plotH + 8, label, tickColor, 1)
  }
  drawText(pixels, width, height, pad.left + plotW - 34, pad.top + plotH + 18, 'TIME', tickColor, 1)
  // Legend: cabinet (teal) and room (blue).
  const legendY = 10
  const legendX = width - 250
  drawLine(pixels, width, height, legendX, legendY + 6, legendX + 20, legendY + 6, [15, 76, 92])
  drawText(pixels, width, height, legendX + 26, legendY, 'CABINET', tickColor, 1)
  drawLine(pixels, width, height, legendX + 110, legendY + 6, legendX + 130, legendY + 6, [36, 99, 168])
  drawText(pixels, width, height, legendX + 136, legendY, 'ROOM', tickColor, 1)
  for (let index = 1; index < series.length; index += 1) {
    const [x0, y0] = project(series[index - 1].timeSeconds, series[index - 1].cabinetPpm)
    const [x1, y1] = project(series[index].timeSeconds, series[index].cabinetPpm)
    drawLine(pixels, width, height, x0, y0, x1, y1, [15, 76, 92])
    const [rx0, ry0] = project(series[index - 1].timeSeconds, series[index - 1].roomPpm)
    const [rx1, ry1] = project(series[index].timeSeconds, series[index].roomPpm)
    drawLine(pixels, width, height, rx0, ry0, rx1, ry1, [36, 99, 168])
  }
  let eventIndex = 0
  for (const event of events) {
    const [x] = project(event.timeSeconds, 0)
    drawLine(pixels, width, height, x, pad.top, x, pad.top + plotH, [180, 83, 9])
    const label = `T=${tickText(Number(event.timeSeconds))}S`
    const labelX = Math.min(Math.max(pad.left + 2, x + 3), width - label.length * 6 - 2)
    drawText(pixels, width, height, labelX, pad.top + 2 + (eventIndex % 3) * 9, label, [180, 83, 9], 1)
    eventIndex += 1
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
