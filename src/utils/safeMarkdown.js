function parseInlines(text) {
  const nodes = []
  const source = String(text || '')
  const pattern = /(\*\*[^*]+\*\*|__[^_]+__|`[^`]+`|\*[^*]+\*)/g
  let last = 0
  for (const match of source.matchAll(pattern)) {
    if (match.index > last) nodes.push({ type: 'text', text: source.slice(last, match.index) })
    const token = match[0]
    if (token.startsWith('**') || token.startsWith('__')) nodes.push({ type: 'strong', text: token.slice(2, -2) })
    else if (token.startsWith('`')) nodes.push({ type: 'code', text: token.slice(1, -1) })
    else nodes.push({ type: 'em', text: token.slice(1, -1) })
    last = match.index + token.length
  }
  if (last < source.length) nodes.push({ type: 'text', text: source.slice(last) })
  if (!nodes.length) nodes.push({ type: 'text', text: '' })
  return nodes
}

function splitRow(line) {
  return String(line || '').trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((cell) => cell.trim())
}

function isTableSeparator(line) {
  return /^\s*\|?\s*:?-{3,}:?\s*(\|\s*:?-{3,}:?\s*)+\|?\s*$/.test(line)
}

function isTableHeaderLine(lines, index) {
  const line = lines[index] || ''
  return line.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])
}

function isBlockStart(lines, index) {
  const line = lines[index] || ''
  return (
    line.startsWith('```')
    || line.startsWith('>')
    || /^#{1,6}\s+/.test(line)
    || /^\s*[-*]\s+/.test(line)
    || /^\s*\d+\.\s+/.test(line)
    || isTableSeparator(line)
    || isTableHeaderLine(lines, index)
  )
}

export function parseMarkdown(source) {
  const lines = String(source || '').replace(/\r\n/g, '\n').split('\n')
  const blocks = []
  let index = 0
  while (index < lines.length) {
    const line = lines[index]
    if (!line.trim()) {
      index += 1
      continue
    }
    if (line.startsWith('```')) {
      const body = []
      index += 1
      while (index < lines.length && !lines[index].startsWith('```')) {
        body.push(lines[index])
        index += 1
      }
      if (index < lines.length) index += 1
      blocks.push({ type: 'code', text: body.join('\n') })
      continue
    }
    if (line.startsWith('>')) {
      const body = []
      while (index < lines.length && lines[index].startsWith('>')) {
        body.push(lines[index].replace(/^>\s?/, ''))
        index += 1
      }
      blocks.push({ type: 'quote', inlines: parseInlines(body.join(' ')) })
      continue
    }
    const heading = line.match(/^(#{1,6})\s+(.+)$/)
    if (heading) {
      blocks.push({ type: 'heading', level: heading[1].length, inlines: parseInlines(heading[2]) })
      index += 1
      continue
    }
    if (line.includes('|') && index + 1 < lines.length && isTableSeparator(lines[index + 1])) {
      const header = splitRow(line).map(parseInlines)
      index += 2
      const rows = []
      while (index < lines.length && lines[index].includes('|') && lines[index].trim()) {
        rows.push(splitRow(lines[index]).map(parseInlines))
        index += 1
      }
      blocks.push({ type: 'table', header, rows })
      continue
    }
    if (/^\s*[-*]\s+/.test(line)) {
      const items = []
      while (index < lines.length && /^\s*[-*]\s+/.test(lines[index])) {
        items.push(parseInlines(lines[index].replace(/^\s*[-*]\s+/, '')))
        index += 1
      }
      blocks.push({ type: 'list', ordered: false, items })
      continue
    }
    if (/^\s*\d+\.\s+/.test(line)) {
      const items = []
      while (index < lines.length && /^\s*\d+\.\s+/.test(lines[index])) {
        items.push(parseInlines(lines[index].replace(/^\s*\d+\.\s+/, '')))
        index += 1
      }
      blocks.push({ type: 'list', ordered: true, items })
      continue
    }
    const paragraph = [line]
    index += 1
    while (index < lines.length && lines[index].trim() && !isBlockStart(lines, index)) {
      paragraph.push(lines[index])
      index += 1
    }
    blocks.push({ type: 'paragraph', inlines: parseInlines(paragraph.join(' ')) })
  }
  return blocks
}
