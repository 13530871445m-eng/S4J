/**
 * BN 模型句柄仓库（Phase 3 Task 5）。
 *
 * 设计目标：
 *   - LLM 永远只看到 modelHandle 字符串，看不到序列化的 pgmpy 模型对象。
 *   - 每个句柄绑定数据集签名，数据集变更后旧句柄立即失效。
 *   - 句柄 30 分钟后过期，避免长时间持有可能过期的模型。
 *   - Python 服务不可用时，build 抛错给调用方（工具层会翻译为 unavailable）。
 */

import { randomUUID } from 'node:crypto'

export const BN_HANDLE_TTL_MS = 30 * 60 * 1000
const BN_BUILD_SCRIPT = 'bn_service.py'
const BN_BUILD_TIMEOUT_MS = 90000

function defaultNow() {
  return Date.now()
}

function defaultGetAccidentsForBuild() {
  return []
}

function defaultGetCauseMap() {
  return {}
}

/**
 * 提取可对外暴露的模型元数据（不含 cpds / 原始模型）。
 */
function buildPublicMetadata(model, datasetSignature, expiresAt) {
  const nodes = Array.isArray(model?.nodes) ? model.nodes.map(String) : []
  return {
    variables: nodes,
    method: model?.method || 'unknown',
    structureSource: model?.structure_source || model?.structureSource || 'unknown',
    sampleSize: Number(model?.sample_size ?? model?.sampleSize ?? 0) || 0,
    datasetSignature,
    expiresAt,
    limitations: Array.isArray(model?.limitations) ? model.limitations.map(String) : []
  }
}

export function createBnModelRepository({
  runPythonService,
  getDatasetSignature,
  now = defaultNow,
  getAccidentsForBuild = defaultGetAccidentsForBuild,
  getCauseMap = defaultGetCauseMap
} = {}) {
  if (typeof runPythonService !== 'function') {
    throw new Error('createBnModelRepository requires runPythonService')
  }
  if (typeof getDatasetSignature !== 'function') {
    throw new Error('createBnModelRepository requires getDatasetSignature')
  }

  const handles = new Map()

  function currentTimeMs() {
    return typeof now === 'function' ? now() : Date.now()
  }

  /**
   * 构建 BN 模型并存储为句柄。
   * @param {{ accidentIds?: number[], causeMapVersion?: string }} input
   * @returns {Promise<{ handle: string, expiresAt: number }>}
   */
  async function build({ accidentIds, causeMapVersion } = {}) {
    const datasetSignature = getDatasetSignature()
    const accidents = await getAccidentsForBuild(Array.isArray(accidentIds) ? accidentIds : [])
    const causeMap = await getCauseMap(causeMapVersion)

    const payload = {
      cmd: 'build',
      accidents,
      cause_map: causeMap || {}
    }

    const model = await runPythonService(BN_BUILD_SCRIPT, payload, BN_BUILD_TIMEOUT_MS)
    if (!model || (model.status && model.status !== 'ok')) {
      const detail = model?.message || model?.status || 'BN build returned no model'
      throw new Error(detail)
    }

    const builtAt = currentTimeMs()
    const expiresAt = builtAt + BN_HANDLE_TTL_MS
    const handle = randomUUID()

    handles.set(handle, {
      model,
      datasetSignature,
      builtAt,
      expiresAt
    })

    return { handle, expiresAt }
  }

  function getRecord(handle) {
    if (!handle || !handles.has(handle)) return null
    const record = handles.get(handle)
    const currentMs = currentTimeMs()
    if (currentMs >= record.expiresAt) {
      handles.delete(handle)
      return null
    }
    if (getDatasetSignature() !== record.datasetSignature) {
      handles.delete(handle)
      return null
    }
    return record
  }

  /**
   * 解析句柄为内部模型对象（仅服务端使用，绝不返回给 LLM）。
   * 失效/过期/签名变更时返回 null。
   */
  function resolve(handle) {
    const record = getRecord(handle)
    return record ? { model: record.model, expiresAt: record.expiresAt } : null
  }

  /**
   * 返回可对外暴露的元数据（不含原始模型）。
   */
  function getMetadata(handle) {
    const record = getRecord(handle)
    if (!record) return null
    return buildPublicMetadata(record.model, record.datasetSignature, record.expiresAt)
  }

  function clear() {
    handles.clear()
  }

  return { build, resolve, getMetadata, clear }
}
