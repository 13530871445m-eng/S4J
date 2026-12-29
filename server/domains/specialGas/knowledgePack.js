import { createHash } from 'node:crypto'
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

export function readKnowledgePack(buffer) {
  const zip = new AdmZip(buffer)
  const manifest = JSON.parse(zip.readAsText('manifest.json'))
  if (manifest.schemaVersion !== 's4jpack-v1') {
    const error = new Error('不支持的知识包版本')
    error.code = 'S4JPACK_VERSION_UNSUPPORTED'
    throw error
  }
  const files = {}
  for (const required of REQUIRED_PACK_FILES) {
    if (!manifest.files?.[required]) {
      const error = new Error(`知识包缺少文件 ${required}`)
      error.code = 'S4JPACK_FILE_MISSING'
      throw error
    }
  }
  for (const [name, meta] of Object.entries(manifest.files || {})) {
    const content = zip.readFile(name)
    if (!content) {
      const error = new Error(`知识包缺少文件 ${name}`)
      error.code = 'S4JPACK_FILE_MISSING'
      throw error
    }
    const digest = sha256(content)
    if (digest !== meta.sha256) {
      const error = new Error(`知识包哈希不匹配 ${name}`)
      error.code = 'S4JPACK_HASH_MISMATCH'
      throw error
    }
    files[name] = JSON.parse(content.toString('utf8'))
  }
  return { manifest, files, sha256: sha256(buffer) }
}

export function archiveFromPack(parsed) {
  const gold = parsed.files['archive/gold.json']
  const source = parsed.files['archive/source.json']
  const meta = parsed.files['archive/meta.json']
  if (!Array.isArray(gold) || !Array.isArray(source) || !Array.isArray(meta)) {
    const error = new Error('知识包归档文件缺失或格式无效')
    error.code = 'S4JPACK_ARCHIVE_REQUIRED'
    throw error
  }
  return { gold, source, meta }
}
