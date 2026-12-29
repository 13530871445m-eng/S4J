<script setup>
import { computed, onMounted } from 'vue'
import { useValidationReviewStore } from '@/stores/validationReview.js'
import StructuredMergeBuilder from './StructuredMergeBuilder.vue'
import { STATUS_LABELS, displayLabel } from '@/config/workbenchDisplayText.js'
import { notifyCaught } from '@/services/notify.js'

const store = useValidationReviewStore()

const rawEntries = computed(() => Object.entries(store.packet?.rawCase || {}).filter(([, value]) => value !== '' && value != null))
const rounds = computed(() => [
  { key: 'a', title: '第一轮标注', data: store.packet?.roundA || null },
  { key: 'b', title: '第二轮标注', data: store.packet?.roundB || null }
])

function evidenceText(item) {
  const field = item?.field || item?.sourceField || '原文字段'
  const quote = item?.quote || item?.text || item?.value || ''
  return `${field}：${quote || '未提供精确引文'}`
}

function selectionReasonText(reason) {
  return ({ dispute: '双轮争议', 'low-certainty': '低确定性', sample: '固定抽样' })[reason] || reason || '固定抽样'
}

function decisionText(decision) {
  return ({
    'accept-a': '采纳第一轮',
    'accept-b': '采纳第二轮',
    merge: '合并两轮',
    insufficient: '信息不足'
  })[decision] || decision
}

function statusText(status) {
  return displayLabel(STATUS_LABELS, status, '待标注')
}

function reportReviewError(error, fallback) {
  notifyCaught(error, fallback)
}

function changeProject(event) {
  store.selectProject(event.target.value).catch((error) => reportReviewError(error, '切换复核项目失败'))
}

function loadReviewCase(caseId) {
  return store.loadCase(caseId).catch((error) => reportReviewError(error, '加载复核案例失败'))
}

function moveReviewCase(step) {
  return store.moveCase(step).catch((error) => reportReviewError(error, '切换复核案例失败'))
}

function submitReview() {
  return store.submitDecision().catch((error) => reportReviewError(error, '提交裁决失败'))
}

function handleKeydown(event) {
  if (event.key === 'ArrowLeft') {
    event.preventDefault()
    moveReviewCase(-1)
  } else if (event.key === 'ArrowRight') {
    event.preventDefault()
    moveReviewCase(1)
  }
}

onMounted(() => { store.loadProjects().catch((error) => reportReviewError(error, '加载复核项目失败')) })
</script>

<template>
  <section
    data-testid="validation-review-workspace"
    class="validation-review-workspace"
    aria-labelledby="validation-review-title"
    tabindex="0"
    @keydown="handleKeydown"
  >
    <header class="review-header">
      <div>
        <span class="eyebrow">内部算法验证</span>
        <h1 id="validation-review-title">验证复核工作台</h1>
        <p>对照事故原文与两轮盲标结果完成裁决。保存前不展示当前算法答案。</p>
      </div>
      <div class="project-control">
        <label for="validation-project">验证项目</label>
        <select id="validation-project" :value="store.activeProjectId" :disabled="store.loading.projects" @change="changeProject">
          <option v-if="store.projects.length === 0" value="">暂无可复核项目</option>
          <option v-for="project in store.projects" :key="project.id" :value="project.id">
            {{ project.id }} · {{ statusText(project.status) }}
          </option>
        </select>
        <strong aria-live="polite">已复核 {{ store.progress.reviewed }} / {{ store.progress.total }}</strong>
      </div>
    </header>

    <p v-if="store.notice" class="review-notice">{{ store.notice }} 未经外部专业复核时，结果最高只能标记为“内部验证通过”。</p>
    <p v-if="store.error" class="review-error" role="alert">{{ store.error }}</p>

    <div v-if="store.loading.projects" class="review-empty">正在读取验证项目…</div>
    <div v-else-if="store.projects.length === 0" class="review-empty">当前没有已经完成双轮标注的验证项目。</div>
    <div v-else-if="store.loading.cases" class="review-empty review-empty--panel">正在生成复核清单…</div>
    <section v-else-if="store.reviewCases.length === 0" class="review-empty review-empty--panel" aria-labelledby="rounds-pending-title">
      <div>
        <span class="eyebrow">当前阶段：{{ statusText(store.activeProject?.status) }}</span>
        <h2 id="rounds-pending-title">双轮标注尚未完成</h2>
        <p>完成 A、B 两轮盲标并通过导入校验后，复核清单才会生成。当前不会展示或虚构任何人工复核案例。</p>
      </div>
    </section>

    <div v-else class="review-layout">
      <aside class="case-rail" aria-label="待复核案例">
        <div class="case-rail__summary">
          <span>复核清单</span>
          <strong>剩余 {{ store.progress.remaining }}</strong>
        </div>
        <div class="case-list">
          <button
            v-for="item in store.reviewCases"
            :key="item.caseId"
            type="button"
            :class="['case-item', { active: item.caseId === store.activeCaseId, reviewed: item.reviewed }]"
            :aria-current="item.caseId === store.activeCaseId ? 'true' : undefined"
            @click="loadReviewCase(item.caseId)"
          >
            <span>{{ item.reviewOrder }} · {{ selectionReasonText(item.selectionReason) }}</span>
            <strong>{{ item.accidentName }}</strong>
            <small>{{ item.accidentType }} · {{ item.reviewed ? '已复核' : '待复核' }}</small>
          </button>
        </div>
        <div class="case-navigation">
          <button data-testid="previous-case" type="button" :disabled="store.activeCaseIndex <= 0" @click="moveReviewCase(-1)">上一条</button>
          <button data-testid="next-case" type="button" :disabled="store.activeCaseIndex < 0 || store.activeCaseIndex >= store.reviewCases.length - 1" @click="moveReviewCase(1)">下一条</button>
        </div>
        <p>可使用键盘 ← → 切换案例。</p>
      </aside>

      <main class="review-main">
        <div v-if="store.loading.packet" class="review-empty">正在读取案例证据…</div>
        <template v-else-if="store.packet">
          <section class="source-card" aria-labelledby="raw-case-title">
            <div class="section-heading">
              <div><span>原始事故记录</span><h2 id="raw-case-title">{{ store.packet.rawCase?.事故名称 || store.packet.caseId }}</h2></div>
              <span class="case-id">{{ store.packet.caseId }}</span>
            </div>
            <dl class="raw-fields">
              <div v-for="([key, value]) in rawEntries" :key="key">
                <dt>{{ key }}</dt><dd>{{ value }}</dd>
              </div>
            </dl>
          </section>

          <section class="difference-card" aria-labelledby="difference-title">
            <div class="section-heading"><div><span>必须裁决</span><h2 id="difference-title">双轮差异</h2></div></div>
            <ul v-if="store.packet.differences?.length">
              <li v-for="difference in store.packet.differences" :key="difference">{{ difference }}</li>
            </ul>
            <p v-else>本案例来自固定复核抽样，双轮未检测到结构化争议。</p>
          </section>

          <div class="round-grid" aria-label="双轮标注对照">
            <article v-for="round in rounds" :key="round.key" data-testid="round-column" class="round-column">
              <header>
                <div><span>盲标 {{ round.key.toUpperCase() }}</span><h2>{{ round.title }}</h2></div>
                <strong>{{ round.data?.informationSufficient === false ? '信息不足' : '信息可评估' }}</strong>
              </header>

              <section>
                <h3>候选案例相关度</h3>
                <div v-if="round.data?.retrievalJudgments?.length" class="annotation-list">
                  <article v-for="item in round.data.retrievalJudgments" :key="item.candidateId">
                    <div><strong>{{ item.candidateId }}</strong><span>等级 {{ item.grade }}</span></div>
                    <p>{{ item.reason }}</p>
                    <blockquote v-for="(evidence, index) in item.evidence || []" :key="index">{{ evidenceText(evidence) }}</blockquote>
                  </article>
                </div>
                <p v-else class="muted">本轮没有候选相关度标注。</p>
              </section>

              <section>
                <h3>事故溯源节点</h3>
                <div v-if="round.data?.trace?.nodes?.length" class="annotation-list">
                  <article v-for="node in round.data.trace.nodes" :key="node.id">
                    <div><strong>L{{ node.levelId }} · {{ node.label }}</strong><span>{{ node.nodeType || '致因节点' }}</span></div>
                    <p>{{ node.reason }}</p>
                    <blockquote v-for="(evidence, index) in node.evidence || []" :key="index">{{ evidenceText(evidence) }}</blockquote>
                  </article>
                </div>
                <p v-else class="muted">本轮没有可由原文支持的溯源节点。</p>
              </section>
            </article>
          </div>

          <section v-if="store.packet.reviewDecision && store.packet.algorithmComparison" class="model-comparison">
            <h2>模型对比（复核完成后显示）</h2>
            <p>以下内容不参与已经保存且不可修改的人工决定。</p>
            <ul>
              <li v-for="item in store.packet.algorithmComparison.rankedCandidates || []" :key="item.candidateId">
                {{ item.candidateId }} · {{ (item.sources || []).join('、') || '未记录候选来源' }}
              </li>
            </ul>
          </section>

          <section class="decision-card" aria-labelledby="decision-title">
            <div class="section-heading"><div><span>人工裁决</span><h2 id="decision-title">复核决定与理由</h2></div></div>
            <div v-if="store.packet.reviewDecision" class="saved-decision">
              <strong>已保存：{{ decisionText(store.packet.reviewDecision.decision) }}</strong>
              <p>{{ store.packet.reviewDecision.rationale }}</p>
              <span>复核决定不可覆盖；如需更正，必须新建验证项目版本。</span>
            </div>
            <form v-else @submit.prevent="submitReview">
              <fieldset class="decision-options">
                <legend>选择最终裁决</legend>
                <label><input v-model="store.decisionDraft.decision" data-testid="decision-accept-a" type="radio" value="accept-a">采纳第一轮</label>
                <label><input v-model="store.decisionDraft.decision" data-testid="decision-accept-b" type="radio" value="accept-b">采纳第二轮</label>
                <label><input v-model="store.decisionDraft.decision" data-testid="decision-merge" type="radio" value="merge">合并两轮</label>
                <label><input v-model="store.decisionDraft.decision" data-testid="decision-insufficient" type="radio" value="insufficient">原文信息不足</label>
              </fieldset>
              <label class="text-field">
                <span>复核理由（必填）</span>
                <textarea v-model="store.decisionDraft.rationale" data-testid="review-rationale" rows="4" placeholder="说明采纳依据，并引用原始事故字段。" />
              </label>
              <label v-if="store.decisionDraft.decision === 'merge'" class="text-field">
                <span>合并标注说明（必填）</span>
                <textarea v-model="store.decisionDraft.mergeNotes" data-testid="merge-notes" rows="3" placeholder="说明保留、删除或合并哪些有原文证据的节点。" />
              </label>
              <section v-if="store.decisionDraft.decision === 'merge'" class="merge-builder" aria-labelledby="merge-builder-title">
                <div>
                  <strong id="merge-builder-title">结构化合并标注</strong>
                  <p>先载入一轮完整标注作为起点，再按原始事故证据修改。保存后不可覆盖。</p>
                </div>
                <div class="merge-builder__actions">
                  <button data-testid="merge-from-a" type="button" @click="store.setMergeBase('a')">载入第一轮</button>
                  <button data-testid="merge-from-b" type="button" @click="store.setMergeBase('b')">载入第二轮</button>
                </div>
                <StructuredMergeBuilder
                  data-testid="merge-annotation"
                  :model-value="store.mergeAnnotation.value"
                  @update:model-value="store.setMergedAnnotation"
                />
                <p v-if="store.mergeAnnotationError" class="merge-builder__error" role="alert">{{ store.mergeAnnotationError }}</p>
              </section>
              <button
                data-testid="submit-review"
                class="primary-action"
                type="button"
                :disabled="!store.canSubmit"
                @click="submitReview"
              >
                {{ store.loading.saving ? '正在保存…' : '保存不可修改的复核决定' }}
              </button>
            </form>
          </section>
        </template>
      </main>
    </div>
  </section>
</template>

<style scoped>
.validation-review-workspace { min-height: 100%; padding: 24px; color: var(--s4j-text-primary); background: var(--s4j-bg); outline: none; }
.validation-review-workspace:focus-visible { box-shadow: inset 0 0 0 2px color-mix(in srgb, var(--s4j-accent) 55%, transparent); }
.review-header { display: flex; align-items: flex-end; justify-content: space-between; gap: 24px; margin-bottom: 16px; }
.eyebrow,.section-heading span,.round-column header span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); letter-spacing: .04em; }
h1 { margin: 4px 0 6px; font-size: var(--s4j-text-3xl); line-height: 1.25; } h2 { margin: 3px 0 0; font-size: var(--s4j-text-lg); line-height: 1.4; } h3 { margin: 0 0 10px; font-size:var(--s4j-text-md); }
.review-header p,.muted { margin: 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.6; }
.project-control { min-width: 300px; display: grid; gap: 6px; } .project-control label { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.project-control select { min-height: 42px; padding: 0 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface); color: inherit; font-size:var(--s4j-text-md); }
.project-control strong { color: var(--s4j-accent-soft); font-size:var(--s4j-text-md); text-align: right; }
.review-notice,.review-error { margin: 0 0 14px; padding: 11px 14px; border-radius: var(--s4j-radius-control); font-size:var(--s4j-text-md); line-height: 1.55; }
.review-notice { border: 1px solid color-mix(in srgb, var(--s4j-info) 32%, transparent); background: color-mix(in srgb, var(--s4j-info) 14%, transparent); color: var(--s4j-info); }
.review-error { border: 1px solid color-mix(in srgb, var(--risk-extreme) 40%, transparent); background: color-mix(in srgb, var(--s4j-danger) 17%, transparent); color: var(--risk-high); }
.review-layout { min-height: 620px; display: grid; grid-template-columns: 250px minmax(0,1fr); gap: 16px; }
.case-rail,.source-card,.difference-card,.round-column,.decision-card,.model-comparison { border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface); }
.case-rail { min-height: 0; display: flex; flex-direction: column; overflow: hidden; }
.case-rail__summary { display: flex; justify-content: space-between; gap: 10px; padding: 14px; border-bottom: 1px solid var(--s4j-border); font-size:var(--s4j-text-md); }
.case-list { flex: 1; min-height: 0; overflow: auto; padding: 8px; }
.case-item { width: 100%; display: grid; gap: 5px; margin-bottom: 7px; padding: 11px; border: 1px solid transparent; border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; text-align: left; cursor: pointer; }
.case-item span,.case-item small { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.45; }.case-item strong { font-size:var(--s4j-text-md); line-height: 1.45; }
.case-item:hover,.case-item:focus-visible,.case-item.active { border-color: color-mix(in srgb, var(--s4j-accent) 55%, transparent); outline: none; background: var(--s4j-accent-bg); }.case-item.reviewed small { color: var(--risk-low); }
.case-navigation { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 10px; border-top: 1px solid var(--s4j-border); }.case-navigation button { min-height: 40px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay-strong); color: inherit; }.case-navigation button:disabled { opacity: .4; }
.case-rail > p { margin: 0; padding: 0 12px 12px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.review-main { min-width: 0; display: grid; align-content: start; gap: 14px; }
.review-empty { display: grid; min-height: 180px; place-content: center; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); }
.review-empty--panel { min-height: 280px; padding: 28px; border: 1px dashed var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface-overlay); text-align: center; }
.review-empty--panel > div { max-width: 620px; }.review-empty--panel h2 { margin: 8px 0; color: var(--s4j-text-primary); font-size:var(--s4j-text-2xl); }.review-empty--panel p { margin: 0; font-size:var(--s4j-text-md); line-height: 1.7; }
.source-card,.difference-card,.decision-card,.model-comparison { padding: 16px; }.section-heading { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; }.case-id { color: var(--s4j-text-secondary); font-family: var(--s4j-font-mono); font-size:var(--s4j-text-base); }
.raw-fields { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 10px; margin: 14px 0 0; }.raw-fields div { padding: 10px 12px; border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); }.raw-fields dt { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.raw-fields dd { margin: 5px 0 0; font-size:var(--s4j-text-md); line-height: 1.6; overflow-wrap: anywhere; }
.difference-card ul,.model-comparison ul { margin: 12px 0 0; padding-left: 22px; color: var(--risk-medium); font-size:var(--s4j-text-md); line-height: 1.65; }.difference-card p,.model-comparison p { color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); }
.round-grid { display: grid; grid-template-columns: repeat(2,minmax(0,1fr)); gap: 14px; align-items: start; }.round-column { min-width: 0; overflow: hidden; }.round-column > header { display: flex; align-items: center; justify-content: space-between; gap: 12px; padding: 14px; border-bottom: 1px solid var(--s4j-border); }.round-column > header > strong { color: var(--risk-low); font-size:var(--s4j-text-base); }.round-column > section { padding: 14px; }.round-column > section + section { border-top: 1px solid var(--s4j-border); }
.annotation-list { display: grid; gap: 9px; }.annotation-list article { padding: 11px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 45%, transparent); }.annotation-list article > div { display: flex; justify-content: space-between; gap: 10px; }.annotation-list strong { font-size:var(--s4j-text-md); }.annotation-list span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.annotation-list p { margin: 7px 0; color: var(--s4j-text-soft); font-size:var(--s4j-text-base); line-height: 1.55; }.annotation-list blockquote { margin: 6px 0 0; padding: 8px 10px; border-left: 3px solid var(--s4j-accent); background: var(--s4j-accent-bg); color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); line-height: 1.55; overflow-wrap: anywhere; }
.model-comparison { border-color: color-mix(in srgb, var(--s4j-info) 35%, transparent); }.saved-decision { margin-top: 14px; padding: 13px; border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--risk-low) 9%, transparent); }.saved-decision strong { color: var(--risk-low); }.saved-decision p { margin: 7px 0; font-size:var(--s4j-text-md); line-height: 1.6; }.saved-decision span { color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }
.decision-options { display: grid; grid-template-columns: repeat(4,minmax(0,1fr)); gap: 8px; margin: 14px 0; padding: 0; border: 0; }.decision-options legend { grid-column: 1/-1; margin-bottom: 5px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); }.decision-options label { min-height: 42px; display: flex; align-items: center; gap: 8px; padding: 0 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); font-size:var(--s4j-text-base); cursor: pointer; }.decision-options label:has(input:checked) { border-color: var(--s4j-accent-hover); background: var(--s4j-accent-bg); }
.text-field { display: grid; gap: 7px; margin-top: 12px; }.text-field span { font-size:var(--s4j-text-base); }.text-field textarea { width: 100%; resize: vertical; box-sizing: border-box; padding: 10px 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 72%, transparent); color: inherit; font: inherit; font-size:var(--s4j-text-md); line-height: 1.55; }.text-field textarea:focus { border-color: var(--s4j-accent-hover); outline: 2px solid color-mix(in srgb, var(--s4j-accent) 16%, transparent); }
.merge-builder { margin-top: 12px; padding: 13px; border: 1px solid color-mix(in srgb, var(--s4j-info) 30%, transparent); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-info) 8%, transparent); }.merge-builder > div:first-child p { margin: 5px 0 0; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.55; }.merge-builder__actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 10px; }.merge-builder__actions button { min-height: 40px; padding: 0 12px; border: 1px solid color-mix(in srgb, var(--s4j-info) 35%, transparent); border-radius: var(--s4j-radius-control); background: color-mix(in srgb, var(--s4j-surface) 55%, transparent); color: var(--s4j-text-soft); font-size:var(--s4j-text-base); cursor: pointer; }.merge-builder__error { margin: 8px 0 0; color: var(--risk-high); font-size:var(--s4j-text-base); }.merge-builder textarea { font-family: var(--s4j-font-mono); }
.primary-action { min-height: 44px; margin-top: 14px; padding: 0 16px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 55%, transparent); border-radius: var(--s4j-radius-control); background: var(--s4j-accent); color: white; font-size:var(--s4j-text-md); font-weight: 700; cursor: pointer; }.primary-action:disabled { opacity: .42; cursor: not-allowed; }
@media (max-width: 1080px) { .review-header { align-items: stretch; flex-direction: column; }.project-control { min-width: 0; }.project-control strong { text-align: left; }.review-layout { grid-template-columns: 220px minmax(0,1fr); }.round-grid { grid-template-columns: 1fr; }.decision-options { grid-template-columns: repeat(2,minmax(0,1fr)); } }
@media (max-width: 720px) { .validation-review-workspace { padding: 16px; }.review-layout { grid-template-columns: 1fr; }.case-rail { max-height: 360px; }.raw-fields { grid-template-columns: 1fr; } }
</style>
