import { shouldUseReasoningEffort } from '../../../shared/config/aiConfig.js'
import { normalizeText } from '../../../shared/utils/dataFormat.js'
import { buildAccidentFromReportText } from '../../reportImportService.js'
import { callLegacyLlm } from '../agent/provider/legacyLlmFacade.js'
import { resolveTransportEgressMode, sanitizeForProvider } from '../agent/egressSanitizer.js'

const DEFAULT_AI_FETCH_TIMEOUT_MS = 60000

export function createAiResponses({
  getAllAccidents,
  getAllRiskPoints,
  getAiConfig,
  normalizeCauseRecords,
  runPythonService,
  getLegacyProviderResolver,
  egressMode,
  fetchImpl,
  timeoutMs
}) {
function collectTopValues(accidents, field, limit = 5) {
  const counter = new Map()
  accidents.forEach((item) => {
    const value = normalizeText(item[field])
    if (!value) return
    counter.set(value, (counter.get(value) || 0) + 1)
  })

  return [...counter.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([value, count]) => ({ value, count }))
}

function filterAccidentsByKeyword(accidents, keyword) {
  const normalizedKeyword = normalizeText(keyword)
  if (!normalizedKeyword) return accidents

  return accidents.filter((item) => {
    const fields = [
      item.事故名称,
      item.涉事单位,
      item.事故类型,
      item.直接原因,
      item.间接原因,
      item.工艺设备,
      item.单元操作,
      item.工艺操作,
      item.运营阶段,
      item.行业,
      item.化工工艺
    ]
      .map(normalizeText)
      .filter(Boolean)
      .join(' ')

    return fields.includes(normalizedKeyword)
  })
}

function extractResponseText(responsePayload) {
  if (typeof responsePayload?.output_text === 'string' && responsePayload.output_text.trim()) {
    return responsePayload.output_text.trim()
  }

  const textParts = []
  const outputItems = Array.isArray(responsePayload?.output) ? responsePayload.output : []
  outputItems.forEach((item) => {
    const content = Array.isArray(item?.content) ? item.content : []
    content.forEach((block) => {
      if (typeof block?.text === 'string') {
        textParts.push(block.text)
      }
    })
  })

  return textParts.join('\n').trim()
}

function parseJsonLoose(text, fallback) {
  if (!text) return fallback
  try {
    return JSON.parse(text)
  } catch {
    const fenced = text.match(/```json\s*([\s\S]*?)```/i) || text.match(/```([\s\S]*?)```/i)
    if (fenced?.[1]) {
      try {
        return JSON.parse(fenced[1].trim())
      } catch {
      }
    }

    const firstBrace = text.indexOf('{')
    const lastBrace = text.lastIndexOf('}')
    if (firstBrace >= 0 && lastBrace > firstBrace) {
      try {
        return JSON.parse(text.slice(firstBrace, lastBrace + 1))
      } catch {
      }
    }
    return fallback
  }
}

async function callResponsesApi({ systemPrompt, userPrompt, userPayload }) {
  const effectiveFetch = fetchImpl || (typeof fetch !== 'undefined' ? fetch : null)
  const effectiveTimeoutMs = Number.isFinite(Number(timeoutMs ?? process.env.S4J_LLM_TIMEOUT_MS)) && Number(timeoutMs ?? process.env.S4J_LLM_TIMEOUT_MS) > 0
    ? Number(timeoutMs ?? process.env.S4J_LLM_TIMEOUT_MS)
    : DEFAULT_AI_FETCH_TIMEOUT_MS

  const serializePrompt = (mode) => {
    const cleanSystem = sanitizeForProvider(systemPrompt, { mode })
    if (userPayload !== undefined) {
      const cleanPayload = sanitizeForProvider(userPayload, { mode })
      return {
        systemPrompt: cleanSystem,
        userPrompt: JSON.stringify(cleanPayload, null, 2)
      }
    }
    return {
      systemPrompt: cleanSystem,
      userPrompt: sanitizeForProvider(userPrompt, { mode })
    }
  }

  // 优先走新 Provider 适配器；无真实 profile 时 callLegacyLlm 返回 null，
  // 自动回退到下方旧直连路径，保持 /api/ai/* 兼容性。
  if (typeof getLegacyProviderResolver === 'function' && getLegacyProviderResolver()) {
    try {
      const provider = getLegacyProviderResolver()()
      const adapterMode = provider?.local ? 'local-raw' : (egressMode === 'cloud-blocked' ? 'cloud-blocked' : 'cloud-redacted')
      const prepared = serializePrompt(adapterMode)
      const text = await callLegacyLlm({
        systemPrompt: prepared.systemPrompt,
        userPrompt: prepared.userPrompt,
        providerResolver: () => provider
      })
      if (text) return text
    } catch (error) {
      if (error?.code === 'AGENT_EGRESS_BLOCKED') {
        throw error
      }
      // 落到旧直连兜底
    }
  }

  const config = getAiConfig(true)
  if (!config.apiKey || !config.model) {
    return null
  }
  if (typeof effectiveFetch !== 'function') {
    throw new Error('fetch is unavailable')
  }

  const directMode = resolveTransportEgressMode({
    providerType: config.provider || 'openai',
    baseUrl: config.baseUrl || '',
    requestedMode: egressMode
  })
  const prepared = serializePrompt(directMode)

  const controller = new AbortController()
  let timedOut = false
  const timer = setTimeout(() => {
    timedOut = true
    controller.abort()
  }, effectiveTimeoutMs)
  if (typeof timer.unref === 'function') timer.unref()

  let response
  try {
    response = await effectiveFetch(`${config.baseUrl.replace(/\/$/, '')}/responses`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${config.apiKey}`
      },
      signal: controller.signal,
      body: JSON.stringify({
        model: config.model,
        input: [
          {
            role: 'system',
            content: [{ type: 'input_text', text: prepared.systemPrompt }]
          },
          {
            role: 'user',
            content: [{ type: 'input_text', text: prepared.userPrompt }]
          }
        ],
        // v1.2（C5）：reasoning_effort 仅对 OpenAI o 系列推理模型有效，避免在 gpt-4o 等模型上误传
        reasoning: config.reasoningEffort && shouldUseReasoningEffort(config.model)
          ? { effort: config.reasoningEffort }
          : undefined
      })
    })
  } catch (error) {
    if (timedOut) {
      throw new Error(`LLM request timed out after ${effectiveTimeoutMs}ms`)
    }
    throw error
  } finally {
    clearTimeout(timer)
  }

  const payload = await response.json().catch(() => ({}))
  if (!response.ok) {
    throw new Error(payload?.error?.message || payload?.message || `LLM request failed: ${response.status}`)
  }
  return extractResponseText(payload)
}

async function createTraceAiResponse(body) {
  const accidents = getAllAccidents()
  const accident = accidents.find((item) =>
    String(item.id) === String(body.accidentId) || normalizeText(item.事故名称) === normalizeText(body.accidentName)
  )

  const fallback = {
    source: 'fallback',
    mode: 'trace',
    matched: Boolean(accident),
    summary: accident ? `${accident.事故名称}。该溯源结果基于本地事故数据集自动生成。` : '未找到完全匹配的事故，已返回通用溯源模板。',
    causes: accident ? normalizeCauseRecords(accident) : [],
    evidence: accident ? [
      { field: '直接原因', value: accident.直接原因 || '未提供' },
      { field: '间接原因', value: accident.间接原因 || '未提供' },
      { field: '工艺设备', value: accident.工艺设备 || '未提供' }
    ] : [],
    recommendations: [
      '结合完整事故链路，复核直接原因与间接原因是否一致。',
      '复查运行阶段、设备防护与应急处置准备情况。',
      '参考相似历史事故，确认当前溯源是否遗漏系统层原因。'
    ]
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical safety analysis assistant. Respond with JSON only.',
      userPayload: {
        task: 'trace',
        query: body.accidentName || body.accidentId || '',
        accident: accident || null,
        localTraceData: body.traceData || null,
        outputSchema: {
          summary: 'string',
          rootCauses: ['string'],
          recommendations: ['string'],
          confidenceNote: 'string'
        }
      }
    })

    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) {
      return fallback
    }

    return {
      ...fallback,
      source: 'llm',
      summary: parsed.summary || fallback.summary,
      rootCauses: Array.isArray(parsed.rootCauses) ? parsed.rootCauses : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations,
      confidenceNote: parsed.confidenceNote || ''
    }
  } catch (error) {
    return {
      ...fallback,
      error: error.message
    }
  }
}

async function createPredictAiResponse(body) {
  const accidents = filterAccidentsByKeyword(getAllAccidents(), body.keyword || '')
  const fallback = {
    source: 'fallback',
    mode: 'predict',
    query: body.keyword || '',
    sampleCount: accidents.length,
    topAccidentTypes: collectTopValues(accidents, '事故类型', 3),
    topDirectCauses: collectTopValues(accidents, '直接原因', 3),
    overview: 'Local statistics were used because no external LLM response is available.',
    recommendations: [

      'Focus on the highest frequency direct causes first.',
      'Verify whether the queried component appears in startup, shutdown, or maintenance stages.',
      'Cross-check the historical accident severity before using the prediction as a control basis.'
    ]
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical accident prediction assistant. Respond with JSON only.',
      userPayload: {
        task: 'predict',
        keyword: body.keyword || '',
        localPrediction: body.localResult || null,
        outputSchema: {
          overview: 'string',
          riskSignals: ['string'],
          recommendations: ['string'],
          confidenceNote: 'string'
        }
      }
    })

    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) {
      return fallback
    }

    return {
      ...fallback,
      source: 'llm',
      overview: parsed.overview || fallback.overview,
      riskSignals: Array.isArray(parsed.riskSignals) ? parsed.riskSignals : [],
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations,
      confidenceNote: parsed.confidenceNote || ''
    }
  } catch (error) {
    return {
      ...fallback,
      error: error.message
    }
  }
}

async function createSolutionAiResponse(body) {
  const accidents = filterAccidentsByKeyword(getAllAccidents(), body.keyword || '')
  const riskPoints = getAllRiskPoints().slice(0, 5)
  const fallback = {
    source: 'fallback',
    mode: 'solution',
    query: body.keyword || '',
    recommendations: [
      'Inspect the device protections and interlocks around the queried component.',
      'Review maintenance, permit-to-work, and abnormal operation procedures.',
      'Prioritize high D-score risk points for corrective action and revalidation.'
    ],
    relatedAccidents: accidents.slice(0, 3).map((item) => ({
      id: item.id,
      name: item.事故名称,
      directCause: item.直接原因,
      indirectCause: item.间接原因
    })),
    relatedRiskPoints: riskPoints.map((item) => ({
      id: item.id,
      name: item.name,
      D: item.D,
      label: item.label
    }))
  }

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You are a chemical safety solution assistant. Respond with JSON only.',
      userPayload: {
        task: 'solution',
        keyword: body.keyword || '',
        localPrediction: body.localPrediction || null,
        relatedAccidents: fallback.relatedAccidents,
        relatedRiskPoints: fallback.relatedRiskPoints,
        outputSchema: {
          recommendations: ['string'],
          engineeringControls: ['string'],
          managementControls: ['string'],
          emergencyActions: ['string']
        }
      }
    })

    const parsed = parseJsonLoose(llmText, null)
    if (!parsed) {
      return fallback
    }

    return {
      ...fallback,
      source: 'llm',
      recommendations: Array.isArray(parsed.recommendations) ? parsed.recommendations : fallback.recommendations,
      engineeringControls: Array.isArray(parsed.engineeringControls) ? parsed.engineeringControls : [],
      managementControls: Array.isArray(parsed.managementControls) ? parsed.managementControls : [],
      emergencyActions: Array.isArray(parsed.emergencyActions) ? parsed.emergencyActions : []
    }

  } catch (error) {
    return {
      ...fallback,
      error: error.message
    }
  }
}

async function createReportImportResponse(body) {
  const fileName = normalizeText(body?.fileName) || 'accident-report.pdf'
  let reportText = normalizeText(body?.reportText)
  let textSource = reportText ? 'manual-text' : 'pdf-python'
  let extractionMeta = {}

  if (!reportText && typeof body?.fileBase64 === 'string' && body.fileBase64.trim()) {
    const extracted = await runPythonService('report_extract_service.py', {
      fileBase64: body.fileBase64,
      fileName
    }, 60000)
    reportText = normalizeText(extracted?.text)
    extractionMeta = {
      pageCount: Number(extracted?.pageCount || 0),
      extractorDetails: Array.isArray(extracted?.details) ? extracted.details : []
    }
  }

  if (!reportText) {
    throw new Error('未能获取事故报告正文，请上传可复制文本的 PDF，或直接粘贴报告内容。')
  }

  let aiResult = null
  let aiStatus = 'heuristic'
  let aiError = ''

  try {
    const llmText = await callResponsesApi({
      systemPrompt: 'You extract structured chemical accident report fields. Return JSON only.',
      userPayload: {
        task: 'report_import',
        fileName,
        reportText,
        outputSchema: {
          accidentName: 'string',
          involvedUnit: 'string',
          province: 'string',
          accidentType: 'string',
          processEquip: 'string',
          directCause: 'string',
          indirectCause: 'string',
          deaths: 'number',
          injuries: 'number',
          economicLoss: 'string',
          engineeringMeasure: 'string',
          managementMeasure: 'string',
          trainingMeasure: 'string',
          emergencyMeasure: 'string',
          workshop: 'string',
          operationStage: 'string',
          chemProcess: 'string',
          unitOperation: 'string',
          processOperation: 'string'
        }
      }
    })

    const parsed = parseJsonLoose(llmText, null)
    if (parsed && typeof parsed === 'object') {
      aiResult = parsed
      aiStatus = 'llm'
    }
  } catch (error) {
    aiStatus = 'fallback'
    aiError = error.message
  }

  const item = buildAccidentFromReportText({
    text: reportText,
    fileName,
    aiResult
  })

  return {
    ok: true,
    item,
    source: aiStatus,
    textSource,
    textLength: reportText.length,
    preview: reportText.slice(0, 280),
    ...extractionMeta,
    aiError
  }
}
  return {
    createTraceAiResponse,
    createPredictAiResponse,
    createSolutionAiResponse,
    createReportImportResponse
  }
}
