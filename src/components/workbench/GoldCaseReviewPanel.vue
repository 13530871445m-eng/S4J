<script setup>
import { computed, onMounted, ref } from 'vue'
import { applyGoldCaseLabels, fetchGoldCases } from '@/services/backendApi.js'
import { notifyError, notifySuccess } from '@/services/notify.js'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'

const APPLY_CONFIRM = 'APPLY_GOLD_CASE_LABELS'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  inline: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'open-accident'])

const loading = ref(false)
const error = ref('')
const searchQuery = ref('')
const statusFilter = ref('all')
const review = ref({ available: false, counts: {}, items: [], message: '' })
const selectedId = ref('')
const reviewer = ref('')
const applyConfirmOpen = ref(false)
const applying = ref(false)

const filters = [
  { key: 'all', label: '全部' },
  { key: 'draft', label: '待复核草稿' },
  { key: 'draft-partial', label: '部分草稿' },
  { key: 'blocked', label: '原文不可核' },
  { key: 'applied-runtime', label: '已回写运行库' }
]

const statusLabel = {
  unlabeled: '未标注',
  draft: '待复核草稿',
  'draft-partial': '部分草稿',
  blocked: '原文不可核',
  'applied-runtime': '已回写运行库'
}

const items = computed(() => Array.isArray(review.value.items) ? review.value.items : [])
const visibleItems = computed(() => {
  const keyword = searchQuery.value.trim().toLowerCase()
  return items.value.filter((item) => {
    if (statusFilter.value !== 'all' && item.status !== statusFilter.value) return false
    if (!keyword) return true
    const haystack = `${item.id} ${item.accidentName} ${item.accidentType} ${item.sourceUrl} ${item.sourceUsed} ${item.blockedReason}`.toLowerCase()
    return haystack.includes(keyword)
  })
})
const selected = computed(() => visibleItems.value.find((item) => String(item.id) === String(selectedId.value)) || visibleItems.value[0] || null)
const selectedIndex = computed(() => visibleItems.value.findIndex((item) => String(item.id) === String(selected.value?.id)))
const canApply = computed(() => {
  if (!props.canEdit || !selected.value) return false
  return ['draft', 'draft-partial'].includes(selected.value.status) && Object.keys(selected.value.applyPatch || {}).length > 0
})

function sourceHref(item) {
  const url = String(item?.sourceUsed || '').trim()
  return /^https?:\/\//i.test(url) ? url : ''
}

function originalHref(item) {
  const url = String(item?.sourceUrl || '').trim()
  return /^https?:\/\//i.test(url) ? url : ''
}

function selectItem(item) {
  selectedId.value = String(item.id)
}

function selectNeighbor(offset) {
  const next = visibleItems.value[selectedIndex.value + offset]
  if (next) selectedId.value = String(next.id)
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    review.value = await fetchGoldCases()
    if (!selectedId.value && review.value.items?.[0]) selectedId.value = String(review.value.items[0].id)
  } catch (cause) {
    error.value = cause?.message || '金标复核队列加载失败'
  } finally {
    loading.value = false
  }
}

async function confirmApply() {
  if (!canApply.value || !selected.value) return
  applying.value = true
  try {
    const result = await applyGoldCaseLabels(selected.value.id, {
      confirm: APPLY_CONFIRM,
      reviewer: reviewer.value
    })
    notifySuccess(result.nextStep || '金标草稿已回写运行库')
    applyConfirmOpen.value = false
    await load()
  } catch (cause) {
    notifyError(cause?.message || '金标草稿回写失败')
  } finally {
    applying.value = false
  }
}

onMounted(load)
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'tool-inline' : 'tool-overlay'" @click.self="!inline && emit('update:modelValue', false)">
    <section class="tool-dialog" aria-labelledby="gold-case-title">
      <header>
        <div>
          <span>专家复核与验证</span>
          <h2 id="gold-case-title">金标案例复核</h2>
        </div>
        <button v-if="!inline" type="button" aria-label="关闭金标复核" @click="emit('update:modelValue', false)">×</button>
      </header>
      <p>对照原文查看待复核草稿。空白字段保持空白。确认回写只更新运行库，不会改写正式快照，也不会执行 data:sync。措施建议需人工对照原文后在档案中填写。</p>
      <div class="progress-grid" aria-label="金标复核进度">
        <span>队列 {{ review.counts?.total ?? 0 }}</span>
        <span>待复核 {{ review.counts?.draft ?? 0 }}</span>
        <span>部分草稿 {{ review.counts?.draftPartial ?? 0 }}</span>
        <span>原文不可核 {{ review.counts?.blocked ?? 0 }}</span>
        <span>已回写 {{ review.counts?.appliedRuntime ?? 0 }}</span>
      </div>
      <div class="filter-row" role="tablist" aria-label="金标状态筛选">
        <button
          v-for="item in filters"
          :key="item.key"
          type="button"
          :aria-pressed="statusFilter === item.key"
          @click="statusFilter = item.key"
        >
          {{ item.label }}
        </button>
      </div>
      <div class="queue-tools">
        <input v-model="searchQuery" type="search" aria-label="搜索金标案例" placeholder="按事故名称、ID 或来源筛选" />
        <S4jButton size="sm" :disabled="selectedIndex <= 0" @click="selectNeighbor(-1)">上一条</S4jButton>
        <S4jButton size="sm" :disabled="selectedIndex < 0 || selectedIndex >= visibleItems.length - 1" @click="selectNeighbor(1)">下一条</S4jButton>
      </div>
      <p v-if="loading">正在加载…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <p v-else-if="review.available === false">{{ review.message }}</p>
      <S4jEmptyState v-else-if="!visibleItems.length" title="当前筛选下没有金标案例" description="先执行 npm.cmd run data:gold-queue 生成本机队列。" />
      <div v-else class="review-layout">
        <ul>
          <li v-for="item in visibleItems" :key="item.id">
            <button type="button" :aria-pressed="String(selected?.id) === String(item.id)" @click="selectItem(item)">
              <strong>{{ item.id }} · {{ item.accidentName }}</strong>
              <span>{{ statusLabel[item.status] || item.status }} · {{ item.confidence || '未评级' }}</span>
            </button>
          </li>
        </ul>
        <article v-if="selected" class="draft-card">
          <h3>{{ selected.accidentName }}</h3>
          <p>状态 {{ statusLabel[selected.status] || selected.status }}。置信度 {{ selected.confidence || '未评级' }}。</p>
          <p v-if="selected.blockedReason" role="status">{{ selected.blockedReason }}</p>
          <p v-if="selected.labels?.notes">{{ selected.labels.notes }}</p>
          <p v-if="originalHref(selected)">
            队列原文：
            <a :href="originalHref(selected)" target="_blank" rel="noopener noreferrer">打开队列网址</a>
          </p>
          <p v-if="sourceHref(selected)">
            本次核对来源：
            <a :href="sourceHref(selected)" target="_blank" rel="noopener noreferrer">打开核对原文</a>
            <span v-if="selected.sourceKind">（{{ selected.sourceKind }}）</span>
          </p>
          <p v-else-if="selected.status === 'blocked'">本次没有可核对的官方原文，草稿字段保持空白。</p>
          <p v-if="selected.labels?.sourceExcerpt">摘录：{{ selected.labels.sourceExcerpt }}</p>
          <dl>
            <div><dt>直接原因</dt><dd>{{ selected.labels?.['直接原因'] || '（空白）' }}</dd></div>
            <div><dt>间接原因</dt><dd>{{ selected.labels?.['间接原因'] || '（空白）' }}</dd></div>
            <div><dt>事故类型</dt><dd>{{ selected.labels?.['事故类型'] || '（空白）' }}</dd></div>
            <div><dt>所在车间</dt><dd>{{ selected.labels?.['所在车间'] || '（空白）' }}</dd></div>
            <div><dt>AcciMap</dt><dd>{{ (selected.labels?.accimapCauses || []).join('、') || '（空白）' }}</dd></div>
            <div><dt>可回写字段</dt><dd>{{ Object.keys(selected.applyPatch || {}).join('、') || '无' }}</dd></div>
            <div><dt>仍空白</dt><dd>{{ (selected.emptyFields || []).join('、') || '无' }}</dd></div>
            <div v-if="selected.suggestionFields?.length"><dt>措施建议草稿</dt><dd>{{ selected.suggestionFields.join('、') }}。这些是调查建议摘录，确认回写不会自动写入档案措施。</dd></div>
          </dl>
          <ul v-if="selected.citations?.length" class="citation-list">
            <li v-for="(cite, index) in selected.citations" :key="index">
              {{ cite.field }} · {{ cite.page || '原文' }}：{{ cite.quote }}
            </li>
          </ul>
          <div class="apply-row">
            <S4jButton size="sm" @click="emit('open-accident', selected.id)">打开档案</S4jButton>
            <input v-if="canEdit" v-model="reviewer" aria-label="复核人" placeholder="复核人" />
            <S4jButton v-if="canEdit" size="sm" variant="primary" :disabled="!canApply || !reviewer.trim()" @click="applyConfirmOpen = true">确认回写运行库</S4jButton>
          </div>
        </article>
      </div>
    </section>
    <S4jConfirmDialog
      :open="applyConfirmOpen"
      title="回写金标草稿到运行库"
      :message="`将把已摘录且非空的原因、类型、车间和 AcciMap 字段写入运行库。措施建议不会自动写入。需要确认口令 ${APPLY_CONFIRM}。正式快照和 public/data 都不会改写。`"
      confirm-text="确认回写运行库"
      :loading="applying"
      @cancel="applyConfirmOpen = false"
      @confirm="confirmApply"
    />
  </div>
</template>

<style scoped>
.tool-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.tool-inline { width: 100%; padding: 20px 24px 28px; }
.tool-dialog { width: min(1080px, 100%); max-height: 90vh; overflow: auto; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; }
.tool-inline .tool-dialog { width: 100%; max-width: 1280px; max-height: none; overflow: visible; margin: 0 auto; box-shadow: var(--s4j-shadow-card); }
.tool-dialog header { display: flex; justify-content: space-between; align-items: center; }
.progress-grid, .filter-row, .queue-tools, .apply-row { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; align-items: center; }
.progress-grid span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.filter-row button, .queue-tools input, .apply-row input { min-height: 32px; padding: 4px 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; }
.filter-row button { cursor: pointer; }
.filter-row button[aria-pressed="true"] { border-color: var(--s4j-accent); background: var(--s4j-accent-bg); }
.queue-tools input { min-width: 220px; flex: 1 1 220px; }
.review-layout { display: grid; grid-template-columns: minmax(220px, 320px) 1fr; gap: 12px; }
.review-layout ul { list-style: none; padding: 0; display: grid; gap: 8px; max-height: 56vh; overflow: auto; }
.review-layout li button { width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; cursor: pointer; }
.review-layout li button[aria-pressed="true"] { border-color: var(--s4j-accent); background: var(--s4j-accent-bg); }
.review-layout li span { display: block; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.draft-card { border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 12px; }
.draft-card h3 { margin: 0 0 8px; }
.draft-card dl { display: grid; gap: 8px; }
.draft-card dt { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.draft-card dd { margin: 0; }
.citation-list { padding-left: 18px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
@media (max-width: 800px) { .review-layout { grid-template-columns: 1fr; } }
</style>
