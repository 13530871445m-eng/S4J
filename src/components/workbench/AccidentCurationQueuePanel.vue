<script setup>
import { computed, onMounted, ref } from 'vue'
import {
  exportAccidentSnapshot,
  fetchAccidentSnapshotStatus,
  fetchCurationQueue
} from '@/services/backendApi.js'
import { notifyError, notifySuccess } from '@/services/notify.js'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  inline: { type: Boolean, default: false },
  canEdit: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'open-accident', 'queue-session'])
const loading = ref(false)
const error = ref('')
const reason = ref('all')
const searchQuery = ref('')
const queue = ref({ total: 0, items: [], progress: {} })
const snapshotStatus = ref(null)
const exportConfirmOpen = ref(false)
const exporting = ref(false)

const filters = [
  { key: 'all', label: '全部待补全' },
  { key: 'missing-layers', label: '缺少四层覆盖' },
  { key: 'missing-indirect', label: '缺少间接原因' },
  { key: 'gb-other', label: 'GB 6441 其他' }
]

const progress = computed(() => queue.value.progress || {})
const visibleItems = computed(() => {
  const keyword = searchQuery.value.trim().toLowerCase()
  const items = Array.isArray(queue.value.items) ? queue.value.items : []
  if (!keyword) return items
  return items.filter((item) => {
    const haystack = `${item.id} ${item.accidentName} ${item.accidentType} ${item.sourceUrl || ''} ${(item.reasons || []).join(' ')}`.toLowerCase()
    return haystack.includes(keyword)
  })
})

function openQueueItem(item) {
  emit('queue-session', {
    ids: visibleItems.value.map((entry) => String(entry.id)),
    currentId: String(item.id),
    reason: reason.value
  })
  emit('open-accident', item.id)
}

function openNextItem() {
  if (!visibleItems.value.length) return
  openQueueItem(visibleItems.value[0])
}

async function load() {
  loading.value = true
  error.value = ''
  try {
    queue.value = await fetchCurationQueue(reason.value === 'all' ? {} : { reason: reason.value })
    snapshotStatus.value = await fetchAccidentSnapshotStatus()
  } catch (cause) {
    error.value = cause?.message || '补全队列加载失败'
  } finally {
    loading.value = false
  }
}

async function changeFilter(nextReason) {
  reason.value = nextReason
  await load()
}

async function confirmExport() {
  if (!props.canEdit) return
  exporting.value = true
  try {
    const result = await exportAccidentSnapshot('EXPORT_RUNTIME_SNAPSHOT')
    notifySuccess(result.nextStep || '正式快照已回写')
    exportConfirmOpen.value = false
    await load()
  } catch (cause) {
    notifyError(cause?.message || '正式快照回写失败')
  } finally {
    exporting.value = false
  }
}

onMounted(load)
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'tool-inline' : 'tool-overlay'" @click.self="!inline && emit('update:modelValue', false)">
    <section class="tool-dialog" aria-labelledby="curation-queue-title">
      <header>
        <div><span>专家复核与验证</span><h2 id="curation-queue-title">事故档案补全队列</h2></div>
        <button v-if="!inline" type="button" aria-label="关闭补全队列" @click="emit('update:modelValue', false)">×</button>
      </header>
      <p>列出缺少四层 AcciMap 覆盖、间接原因，或 GB 6441 归入“其他”的事故。覆盖率按运行库真实层级统计，不按原因编码个数。</p>
      <div class="progress-grid" aria-label="补全进度">
        <span>样本 {{ progress.sampleCount ?? 0 }}</span>
        <span>待补全 {{ progress.queuedCount ?? 0 }}</span>
        <span>四层覆盖 {{ progress.completeLayerCount ?? 0 }}（{{ progress.completeLayerRate ?? 0 }}%）</span>
        <span>缺间接原因 {{ progress.missingIndirectCount ?? 0 }}</span>
        <span>归入其他 {{ progress.gbOtherCount ?? 0 }}</span>
      </div>
      <div class="filter-row" role="tablist" aria-label="补全队列筛选">
        <button
          v-for="item in filters"
          :key="item.key"
          type="button"
          :aria-pressed="reason === item.key"
          @click="changeFilter(item.key)"
        >
          {{ item.label }}
        </button>
      </div>
      <div class="queue-tools">
        <input
          v-model="searchQuery"
          type="search"
          aria-label="搜索待补全事故"
          placeholder="按事故名称、ID 或原因筛选"
        />
        <S4jButton size="sm" :disabled="!visibleItems.length" @click="openNextItem">打开下一条</S4jButton>
        <span>当前列出 {{ visibleItems.length }} 条</span>
      </div>
      <p v-if="snapshotStatus" class="snapshot-note">
        运行库 {{ snapshotStatus.runtimeCount ?? 0 }} 条，正式快照 {{ snapshotStatus.snapshotCount ?? 0 }} 条。
        {{ snapshotStatus.payloadMatch ? '当前 payload 一致。' : '运行库与正式快照 payload 不一致，普通修订不会自动回写。' }}
        回写后请执行 <code>npm.cmd run data:sync</code>。
      </p>
      <div v-if="canEdit" class="export-row">
        <S4jButton size="sm" variant="primary" @click="exportConfirmOpen = true">回写正式快照</S4jButton>
      </div>
      <p v-if="loading">正在加载…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <S4jEmptyState v-else-if="!visibleItems.length" title="当前筛选下没有待补全事故" description="已达到四层覆盖、具备间接原因且未归入其他的记录不会进入该队列。" />
      <ul v-else>
        <li v-for="item in visibleItems" :key="item.id">
          <button type="button" @click="openQueueItem(item)">
            <strong>{{ item.accidentName }}</strong>
            <span>{{ item.reasons.join('；') }} · {{ item.layerCount ?? 0 }} 层</span>
          </button>
          <a
            v-if="/^https?:\/\//i.test(item.sourceUrl || '')"
            class="source-link"
            :href="item.sourceUrl"
            target="_blank"
            rel="noopener noreferrer"
            @click.stop
          >打开原文</a>
        </li>
      </ul>
    </section>
    <S4jConfirmDialog
      :open="exportConfirmOpen"
      title="回写正式事故快照"
      message="将把当前运行库中的事故档案写入 server/workspace/accidents.json。普通保存不会自动改写该文件。public/data 中的启发式回填不会被合并进来。回写后请再执行 npm.cmd run data:sync。"
      confirm-text="确认回写"
      :loading="exporting"
      @cancel="exportConfirmOpen = false"
      @confirm="confirmExport"
    />
  </div>
</template>

<style scoped>
.tool-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.tool-inline { width: 100%; padding: 20px 24px 28px; }
.tool-dialog { width: min(760px, 100%); max-height: 86vh; overflow: auto; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; }
.tool-inline .tool-dialog { width: 100%; max-width: 1120px; max-height: none; overflow: visible; margin: 0 auto; box-shadow: var(--s4j-shadow-card); }
.tool-dialog header { display: flex; justify-content: space-between; align-items: center; }
.tool-dialog ul { list-style: none; padding: 0; display: grid; gap: 8px; }
.tool-dialog li button { width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; cursor: pointer; }
.tool-dialog li { display: grid; gap: 4px; }
.tool-dialog li span { display: block; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.source-link { justify-self: start; font-size: var(--s4j-text-sm); }
.progress-grid, .filter-row, .export-row, .queue-tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0; align-items: center; }
.queue-tools input { min-width: 220px; flex: 1 1 220px; min-height: 32px; padding: 4px 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; }
.queue-tools span { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.progress-grid span, .snapshot-note { color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.filter-row button { min-height: 32px; padding: 4px 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; cursor: pointer; }
.filter-row button[aria-pressed="true"] { border-color: var(--s4j-accent); background: var(--s4j-accent-bg); }
.snapshot-note { margin: 8px 0; }
</style>
