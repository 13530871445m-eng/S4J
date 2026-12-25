<script setup>
import { computed, ref, watch } from 'vue'
import { fetchWorkbenchTrust } from '@/services/workbenchApi.js'
import { RESULT_STATUS } from '@shared/config/workbenchTrust.js'
import { STATUS_LABELS, displayLabel, releaseStatusTone } from '@/config/workbenchDisplayText.js'
import S4jLoading from '@/components/ui/S4jLoading.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  inline: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])
const loading = ref(false)
const error = ref('')
const trust = ref({ sources: [], models: [] })

const statusCounts = computed(() => trust.value.models.reduce((counts, model) => {
  counts[model.releaseStatus] = (counts[model.releaseStatus] || 0) + 1
  return counts
}, {}))

function close() { emit('update:modelValue', false) }
function statusText(status) { return displayLabel(STATUS_LABELS, status) }
async function loadTrust() {
  loading.value = true
  error.value = ''
  try { trust.value = await fetchWorkbenchTrust() }
  catch (cause) { error.value = cause?.message || '模型与来源信息加载失败' }
  finally { loading.value = false }
}

watch(() => props.modelValue || props.inline, (visible) => { if (visible) loadTrust() }, { immediate: true })
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'panel-inline' : 'panel-overlay'" @click.self="!inline && close()">
    <section class="panel-card" aria-labelledby="validation-title">
      <header><div><span>证据门控</span><h2 id="validation-title">算法、模型与来源</h2></div><button v-if="!inline" type="button" aria-label="关闭" @click="close">×</button></header>
      <div class="panel-body">
        <S4jLoading v-if="loading" text="正在加载模型注册信息…" />
        <p v-else-if="error" role="alert">{{ error }}</p>
        <template v-else>
          <div class="status-grid">
            <article><strong>{{ statusCounts[RESULT_STATUS.QUALIFIED] || 0 }}</strong><span>{{ statusText(RESULT_STATUS.QUALIFIED) }}</span></article>
            <article><strong>{{ statusCounts[RESULT_STATUS.INTERNALLY_VALIDATED] || 0 }}</strong><span>{{ statusText(RESULT_STATUS.INTERNALLY_VALIDATED) }}</span></article>
            <article><strong>{{ statusCounts.research || 0 }}</strong><span>{{ statusText(RESULT_STATUS.RESEARCH) }}</span></article>
            <article><strong>{{ statusCounts.disabled || 0 }}</strong><span>{{ statusText(RESULT_STATUS.DISABLED) }}</span></article>
            <article><strong>{{ trust.sources.length }}</strong><span>可追溯来源</span></article>
          </div>
          <h3>模型注册</h3>
          <article v-for="model in trust.models" :key="model.id" class="record-card">
            <div><strong>{{ model.id }} · {{ model.version }}</strong><span :data-status="model.releaseStatus" :class="releaseStatusTone(model.releaseStatus)">{{ statusText(model.releaseStatus) }}</span></div>
            <p>{{ model.method }}</p><small>验证报告：{{ model.validationReportId || '尚无' }}</small>
          </article>
          <h3>方法来源</h3>
          <article v-for="source in trust.sources" :key="source.id" class="record-card">
            <div><strong>{{ source.title }}</strong><span>等级 {{ source.level }}</span></div>
            <p>{{ source.scope }}</p><small>{{ source.doi ? `DOI ${source.doi}` : source.url }}</small>
          </article>
        </template>
      </div>
    </section>
  </div>
</template>

<style scoped>
.panel-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); display: grid; place-items: center; padding: 20px; background: var(--s4j-scrim); }
.panel-inline { width: 100%; padding: 20px 24px 28px; }
.panel-card { width: min(920px,96vw); max-height: 90vh; display: flex; flex-direction: column; border: 1px solid var(--s4j-border); border-radius: 18px; color: var(--s4j-text-primary); background: var(--s4j-surface); box-shadow: var(--s4j-shadow-panel); }
.panel-inline .panel-card { width: 100%; max-width: 1120px; max-height: none; margin: 0 auto; box-shadow: var(--s4j-shadow-card); }
header { display: flex; justify-content: space-between; gap: 16px; padding: 18px 20px; border-bottom: 1px solid var(--s4j-border); } header span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); } h2 { margin: 4px 0 0; font-size:var(--s4j-text-2xl); } header button { min-width: 40px; height: 40px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: inherit; background: transparent; font-size:var(--s4j-text-2xl); }
.panel-body { padding: 20px; overflow: auto; font-size:var(--s4j-text-md); }.status-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; }.status-grid article,.record-card { border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); background: var(--s4j-surface-overlay); }.status-grid article { padding: 15px; }.status-grid strong,.status-grid span { display: block; }.status-grid strong { font-size:var(--s4j-text-3xl); }.status-grid span,.record-card p,.record-card small { margin-top: 5px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); line-height: 1.55; }
h3 { margin: 22px 0 10px; font-size:var(--s4j-text-lg); }.record-card { padding: 14px; margin-bottom: 10px; }.record-card>div { display: flex; justify-content: space-between; gap: 12px; }.record-card p { margin-bottom: 5px; }.record-card span[data-status='disabled'], .tone-danger { color: var(--risk-high); }.record-card span[data-status='research'], .tone-caution { color: var(--risk-medium); }.record-card span[data-status='qualified'], .tone-qualified { color: var(--s4j-accent-soft); }.tone-internal { color: var(--s4j-text-secondary); }
@media(max-width:720px){.status-grid{grid-template-columns:repeat(2,1fr)}}
</style>
