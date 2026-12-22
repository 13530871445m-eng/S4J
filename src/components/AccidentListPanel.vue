<script setup>
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import S4jSkeleton from '@/components/ui/S4jSkeleton.vue'

defineProps({
  accidentType: { type: String, default: '' },
  items: { type: Array, default: () => [] },
  total: { type: Number, default: 0 },
  hasMore: { type: Boolean, default: false },
  loading: { type: Boolean, default: false },
  selectedId: { type: [String, Number], default: null }
})

const emit = defineEmits(['select', 'load-more', 'back'])
function select(id) { emit('select', String(id)) }
</script>

<template>
  <section class="accident-list-panel" aria-label="事故列表">
    <header class="list-header">
      <button class="back-button" type="button" @click="emit('back')">← 返回总览</button>
      <div><h2>{{ accidentType || '全部' }}事故列表</h2><p>选择事故后查看证据、仿真监测、溯源和后果经验分布。</p></div>
      <span class="list-count">已显示 {{ items.length }} / {{ total }}</span>
    </header>

    <S4jSkeleton v-if="loading && !items.length" type="table" :rows="5" />
    <S4jEmptyState v-else-if="!items.length" title="当前筛选条件下没有事故记录。" description="调整顶部筛选条件或返回总览后重试。" />
    <div v-else class="table-scroll">
      <table>
        <colgroup>
          <col class="col-name" /><col class="col-time" /><col class="col-risk" /><col class="col-casualty" /><col class="col-equipment" />
        </colgroup>
        <thead><tr><th>事故名称</th><th>发生时间</th><th>风险等级</th><th>死亡/受伤</th><th>主要设备</th></tr></thead>
        <tbody>
          <tr
            v-for="item in items"
            :key="item.id"
            data-accident-row
            tabindex="0"
            :aria-selected="String(selectedId ?? '') === String(item.id)"
            :class="{ selected: String(selectedId ?? '') === String(item.id) }"
            @click="select(item.id)"
            @keydown.enter.prevent="select(item.id)"
            @keydown.space.prevent="select(item.id)"
          >
            <td><strong :title="item.accidentName">{{ item.accidentName }}</strong><span class="type-label">{{ item.accidentType }}</span><span v-if="String(selectedId ?? '') === String(item.id)" class="sr-only">已选中</span></td>
            <td class="mono-cell">{{ item.occurredAt || '—' }}</td>
            <td><span class="risk-pill" :data-risk="item.riskLevel">{{ item.riskLevel }}</span></td>
            <td class="mono-cell">{{ item.deaths || 0 }} / {{ item.injuries || 0 }}</td>
            <td><span class="equipment-text" :title="item.equipment">{{ item.equipment || '—' }}</span></td>
          </tr>
        </tbody>
      </table>
    </div>

    <footer class="list-footer"><S4jLoading v-if="loading" inline /><button v-if="hasMore" data-load-more class="load-more" type="button" :disabled="loading" @click="emit('load-more')">{{ loading ? '加载中…' : '加载更多' }}</button></footer>
  </section>
</template>

<style scoped>
.accident-list-panel { height: 100%; display: flex; flex-direction: column; min-width: 0; padding: 18px 22px 12px; color: var(--s4j-text-primary); background: transparent; }
.list-header {
  min-height: 54px;
  display: grid;
  grid-template-columns: auto minmax(0, 1fr) auto;
  align-items: center;
  gap: 16px;
  margin-bottom: 14px;
}
.list-header h2, .list-header p { margin: 0; }
.list-header h2 { font-size: var(--s4j-text-lg); font-weight: var(--s4j-font-weight-bold); letter-spacing: -0.01em; }
.list-header p { margin-top: 3px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.45; }
.back-button, .load-more {
  min-height: 40px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  padding: 0 14px;
  color: var(--s4j-text-primary);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card);
  cursor: pointer;
  font-size: var(--s4j-text-base);
  font-weight: var(--s4j-font-weight-medium);
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), transform var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.back-button:hover, .load-more:hover { border-color: var(--s4j-accent-border); background: var(--s4j-accent-bg); }
.back-button:focus-visible, .load-more:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.list-count {
  padding: 6px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  background: var(--s4j-surface-card);
  color: var(--s4j-text-secondary);
  font-family: var(--s4j-font-mono);
  font-variant-numeric: tabular-nums;
  font-size: var(--s4j-text-sm);
}
.table-scroll {
  flex: 1;
  min-height: 0;
  overflow: auto;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-panel);
  background: var(--s4j-surface-card);
  box-shadow: var(--s4j-shadow-card), inset 0 1px 0 var(--s4j-highlight-line);
}
table { width: 100%; border-collapse: separate; border-spacing: 0; table-layout: fixed; }
.col-name { width: 50%; }
.col-time { width: 13%; }
.col-risk { width: 13%; }
.col-casualty { width: 10%; }
.col-equipment { width: 14%; }
th, td { padding: 10px 15px; border-bottom: 1px solid var(--s4j-border); text-align: left; vertical-align: middle; font-size: var(--s4j-text-md); font-variant-numeric: tabular-nums; }
thead { position: sticky; top: 0; z-index: 4; }
th {
  position: sticky;
  top: 0;
  z-index: 4;
  height: 44px;
  color: var(--s4j-text-secondary);
  background-color: var(--s4j-surface-muted);
  border-bottom: 1px solid var(--s4j-border-strong);
  box-shadow: 0 2px 6px var(--s4j-surface-overlay);
  font-size: var(--s4j-text-xs);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: .06em;
  text-transform: uppercase;
}
tbody tr { height: 76px; cursor: pointer; transition: background var(--s4j-duration-fast) var(--s4j-ease-expo), box-shadow var(--s4j-duration-fast) var(--s4j-ease-expo); }
tbody tr:hover, tbody tr:focus-visible { background: var(--s4j-surface-hover); outline: none; }
.selected { background: var(--s4j-accent-bg); box-shadow: inset 3px 0 var(--s4j-accent); }
.selected td:first-child strong::after { content: ' · 已选中'; color: var(--s4j-accent); font-size: var(--s4j-text-sm); font-weight: var(--s4j-font-weight-medium); }
td:first-child strong { display: -webkit-box; overflow: hidden; -webkit-box-orient: vertical; -webkit-line-clamp: 3; color: var(--s4j-text-primary); font-size: var(--s4j-text-md); font-weight: var(--s4j-font-weight-medium); line-height: 1.4; }
.mono-cell { font-family: var(--s4j-font-mono); font-size: var(--s4j-text-sm); color: var(--s4j-text-soft); }
.type-label { display: block; margin-top: 3px; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
.equipment-text { display: block; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; color: var(--s4j-text-soft); font-size: var(--s4j-text-base); }
/* 风险等级徽章：消费 --risk-* 新值，软底 color-mix 随主题自适配 */
.risk-pill {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  width: fit-content;
  padding: 4px 10px;
  border-radius: 999px;
  color: var(--risk-low);
  background: color-mix(in srgb, var(--risk-low) 12%, transparent);
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-medium);
}
.risk-pill::before { content: ''; width: 6px; height: 6px; border-radius: 50%; background: currentColor; }
.risk-pill[data-risk='重大风险'] { color: var(--risk-extreme); background: color-mix(in srgb, var(--risk-extreme) 14%, transparent); }
.risk-pill[data-risk='较大风险'] { color: var(--risk-high); background: color-mix(in srgb, var(--risk-high) 13%, transparent); }
.risk-pill[data-risk='一般风险'] { color: var(--risk-medium); background: color-mix(in srgb, var(--risk-medium) 12%, transparent); }
/* 亮色浅底 AA 对比度补偿（已登记于 scripts/audit-hardcoded-colors.mjs 豁免名单，理由：主题专属对比度修正） */
[data-theme='light'] .risk-pill[data-risk='重大风险'] { color: #8f2424; }
[data-theme='light'] .risk-pill[data-risk='较大风险'] { color: #a13c1a; }
[data-theme='light'] .risk-pill[data-risk='一般风险'] { color: #9c6410; }
[data-theme='light'] .risk-pill { color: #3f6614; }
.empty-cell { height: 180px; text-align: center; color: var(--s4j-text-secondary); }
.list-footer { min-height: 52px; display: flex; align-items: center; justify-content: flex-end; gap: 12px; padding-top: 8px; }
.loading-text { color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); }
.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
