import { createHash } from 'node:crypto'
import { inflateRawSync } from 'node:zlib'
import AdmZip from 'adm-zip'
import { SPECIAL_GAS_BARRIERS } from '../../../shared/domain/specialGas/barrierCatalog.js'
import { SPECIAL_GAS_EQUIPMENT } from '../../../shared/domain/specialGas/equipmentCatalog.js'
import { SPECIAL_GAS_MATERIALS } from '../../../shared/domain/specialGas/materialCatalog.js'
import { SPECIAL_GAS_SOURCES } from '../../../shared/domain/specialGas/sourceCatalog.js'
import { SPECIAL_GAS_COMPLIANCE_RULES } from '../../../shared/domain/specialGas/complianceRules.js'

function sha256(buffer) {
  return createHash('sha256').update(buffer).digest('hex')
}

function canonical(value) {
  return Buffer.from(`${JSON.stringify(value, null, 2)}\n`, 'utf8')
}

export function buildKnowledgePack({ archive = { gold: [], source: [], meta: [] } } = {}) {
  const files = {
    'catalogs/materials.json': canonical(SPECIAL_GAS_MATERIALS),
    'catalogs/equipment.json': canonical(SPECIAL_GAS_EQUIPMENT),
    'catalogs/sources.json': canonical(SPECIAL_GAS_SOURCES),
    'catalogs/barriers.json': canonical(SPECIAL_GAS_BARRIERS),
    'catalogs/compliance-rules.json': canonical(SPECIAL_GAS_COMPLIANCE_RULES),
    'archive/gold.json': canonical(archive.gold || []),
    'archive/source.json': canonical(archive.source || []),
    'archive/meta.json': canonical(archive.meta || [])
  }
  const manifest = {
    schemaVersion: 's4jpack-v1',
    createdAt: new Date().toISOString(),
    files: Object.fromEntries(Object.entries(files).map(([name, buffer]) => [name, { sha256: sha256(buffer), bytes: buffer.length }]))
  }
  const zip = new AdmZip()
  zip.addFile('manifest.json', canonical(manifest))
  for (const [name, buffer] of Object.entries(files)) zip.addFile(name, buffer)
  const packed = zip.toBuffer()
  return { buffer: packed, manifest, sha256: sha256(packed) }
}

const REQUIRED_PACK_FILES = Object.freeze([
  'catalogs/materials.json',
  'catalogs/equipment.json',
  'catalogs/sources.json',
  'catalogs/barriers.json',
  'catalogs/compliance-rules.json',
  'archive/gold.json',
  'archive/source.json',
  'archive/meta.json'
])

export const S4JPACK_LIMITS = Object.freeze({
  maxEntries: 32,
  maxFileBytes: 4 * 1024 * 1024,
  maxTotalUncompressedBytes: 8 * 1024 * 1024
})

function packError(message, code) {
  const error = new Error(message)
  error.code = code
  return error
}

function safeEntryName(name) {
  const value = String(name || '')
  return Boolean(value) && !value.startsWith('/') && !value.includes('\\') && !value.split('/').includes('..')
}

// Decompress a single zip entry with a hard output cap, independent of the declared header size.
export function readZipEntryBounded(zip, name, maxBytes = S4JPACK_LIMITS.maxFileBytes) {
  const entry = zip.getEntry(name)
  if (!entry) return null
  const method = Number(entry?.header?.method ?? -1)
  let data
  if (method === 0) {
    data = entry.getCompressedData()
  } else if (method === 8) {
    const compressed = entry.getCompressedData()
    if (!compressed) return null
    try {
      data = inflateRawSync(compressed, { maxOutputLength: maxBytes })
    } catch (error) {
      if (error?.code === 'ERR_BUFFER_TOO_LARGE' || error?.code === 'ERR_OUT_OF_RANGE' || /maxOutputLength/i.test(String(error?.message))) {
        throw packError('知识包解压后体积超过上限', 'S4JPACK_TOO_LARGE')
      }
      throw packError('知识包压缩数据无效', 'S4JPACK_INVALID')
    }
  } else {
    throw packError(`不支持的压缩方式: ${method}`, 'S4JPACK_INVALID')
  }
  if (!Buffer.isBuffer(data)) return null
  if (data.length > maxBytes) throw packError('知识包解压后体积超过上限', 'S4JPACK_TOO_LARGE')
  return data
}

export function readKnowledgePack(buffer) {
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) throw packError('知识包为空', 'S4JPACK_EMPTY')
  const zip = new AdmZip(buffer)
  const entries = zip.getEntries()
  if (entries.length > S4JPACK_LIMITS.maxEntries) throw packError('知识包条目数超过上限', 'S4JPACK_TOO_LARGE')
  let declaredBytes = 0
  for (const entry of entries) {
    if (!safeEntryName(entry?.entryName)) throw packError('知识包包含非法路径', 'S4JPACK_INVALID_PATH')
    const size = Number(entry?.header?.size ?? 0)
    if (!Number.isFinite(size) || size < 0) throw packError('知识包条目大小无效', 'S4JPACK_INVALID')
    declaredBytes += size
    if (size > S4JPACK_LIMITS.maxFileBytes || declaredBytes > S4JPACK_LIMITS.maxTotalUncompressedBytes) {
      throw packError('知识包解压后体积超过上限', 'S4JPACK_TOO_LARGE')
    }
  }
  const manifestBytes = readZipEntryBounded(zip, 'manifest.json', S4JPACK_LIMITS.maxFileBytes)
  if (!manifestBytes) throw packError('知识包缺少 manifest.json', 'S4JPACK_FILE_MISSING')
  let actualBytes = manifestBytes.length
  if (actualBytes > S4JPACK_LIMITS.maxTotalUncompressedBytes) throw packError('知识包解压后体积超过上限', 'S4JPACK_TOO_LARGE')
  let manifest
  try {
    manifest = JSON.parse(manifestBytes.toString('utf8'))
  } catch {
    throw packError('知识包 manifest.json 不是有效 JSON', 'S4JPACK_INVALID')
  }
  if (manifest.schemaVersion !== 's4jpack-v1') throw packError('不支持的知识包版本', 'S4JPACK_VERSION_UNSUPPORTED')
  const files = {}
  for (const required of REQUIRED_PACK_FILES) {
    if (!manifest.files?.[required]) throw packError(`知识包缺少文件 ${required}`, 'S4JPACK_FILE_MISSING')
  }
  const manifestEntries = Object.entries(manifest.files || {})
  if (manifestEntries.length > S4JPACK_LIMITS.maxEntries) throw packError('知识包文件清单超过上限', 'S4JPACK_TOO_LARGE')
  for (const [name, meta] of manifestEntries) {
    if (!safeEntryName(name)) throw packError('知识包包含非法路径', 'S4JPACK_INVALID_PATH')
    const content = readZipEntryBounded(zip, name, S4JPACK_LIMITS.maxFileBytes)
    if (!content) throw packError(`知识包缺少文件 ${name}`, 'S4JPACK_FILE_MISSING')
    actualBytes += content.length
    if (actualBytes > S4JPACK_LIMITS.maxTotalUncompressedBytes) throw packError('知识包解压后体积超过上限', 'S4JPACK_TOO_LARGE')
    const digest = sha256(content)
    if (digest !== meta.sha256) throw packError(`知识包哈希不匹配 ${name}`, 'S4JPACK_HASH_MISMATCH')
    files[name] = JSON.parse(content.toString('utf8'))
  }
  return { manifest, files, sha256: sha256(buffer) }
}

export function archiveFromPack(parsed) {
  const gold = parsed.files['archive/gold.json']
  const source = parsed.files['archive/source.json']
  const meta = parsed.files['archive/meta.json']
  if (!Array.isArray(gold) || !Array.isArray(source) || !Array.isArray(meta)) {
    throw packError('知识包归档文件缺失或格式无效', 'S4JPACK_ARCHIVE_REQUIRED')
  }
  return { gold, source, meta }
}

const CATALOG_FILES = Object.freeze({
  'catalogs/materials.json': SPECIAL_GAS_MATERIALS,
  'catalogs/equipment.json': SPECIAL_GAS_EQUIPMENT,
  'catalogs/sources.json': SPECIAL_GAS_SOURCES,
  'catalogs/barriers.json': SPECIAL_GAS_BARRIERS,
  'catalogs/compliance-rules.json': SPECIAL_GAS_COMPLIANCE_RULES
})

// Import applies archive records only; catalogs ship for traceability and are compared against the runtime.
export function compareKnowledgePackCatalogs(parsed) {
  const mismatches = []
  for (const [name, current] of Object.entries(CATALOG_FILES)) {
    const packed = parsed.files?.[name]
    if (JSON.stringify(packed) !== JSON.stringify(current)) mismatches.push(name)
  }
  return { matched: mismatches.length === 0, mismatches, applied: false }
}
