const LOOPBACK = 'http://127.0.0.1:11434'

function blocked(message, code = 'COPILOT_CLOUD_BLOCKED') {
  const error = new Error(message)
  error.code = code
  return error
}

export function createSpecialGasCopilotService({ fetchImpl = fetch, now = () => new Date().toISOString() } = {}) {
  let cloudBlocked = true
  const approvals = new Map()

  async function discover() {
    if (!cloudBlocked) {
      return { available: false, cloudBlocked, endpoint: LOOPBACK, message: '涉密锁已解除但仍只允许本机回环探测' }
    }
    try {
      const response = await fetchImpl(`${LOOPBACK}/api/tags`, { method: 'GET' })
      if (!response.ok) return { available: false, cloudBlocked, endpoint: LOOPBACK, models: [] }
      const body = await response.json()
      return { available: true, cloudBlocked, endpoint: LOOPBACK, models: (body.models || []).map((item) => item.name).filter(Boolean) }
    } catch {
      return { available: false, cloudBlocked, endpoint: LOOPBACK, models: [] }
    }
  }

  function setCloudBlocked(value) {
    cloudBlocked = value !== false
    return { cloudBlocked }
  }

  async function chat({ prompt, model = 'qwen2.5:7b', runId = null } = {}) {
    if (!cloudBlocked) throw blocked('涉密模式要求保持 cloud-blocked，禁止云端出口')
    const status = await discover()
    if (!status.available) throw blocked('本机 Ollama 不可用', 'COPILOT_OLLAMA_UNAVAILABLE')
    const response = await fetchImpl(`${LOOPBACK}/api/generate`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ model, prompt: String(prompt || ''), stream: false })
    })
    if (!response.ok) throw blocked('本机模型调用失败', 'COPILOT_OLLAMA_FAILED')
    const body = await response.json()
    const draftId = `draft-${approvals.size + 1}`
    const draft = { id: draftId, runId, text: String(body.response || ''), status: 'pending-approval', createdAt: now() }
    approvals.set(draftId, draft)
    return draft
  }

  function approve({ draftId, reviewer, confirm } = {}) {
    if (confirm !== 'APPROVE_COPILOT_WRITE') throw blocked('写入前需要人工确认 APPROVE_COPILOT_WRITE', 'COPILOT_APPROVAL_REQUIRED')
    if (!String(reviewer || '').trim()) throw blocked('审批人不能为空', 'COPILOT_APPROVAL_REQUIRED')
    const draft = approvals.get(String(draftId || ''))
    if (!draft) throw blocked('待审批草稿不存在', 'COPILOT_DRAFT_NOT_FOUND')
    draft.status = 'approved'
    draft.reviewer = String(reviewer).trim()
    draft.approvedAt = now()
    return draft
  }

  return Object.freeze({ discover, setCloudBlocked, chat, approve, getCloudBlocked: () => cloudBlocked })
}
