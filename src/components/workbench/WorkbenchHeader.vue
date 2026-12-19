<script setup>
import { reactive, watch } from 'vue'
import { useTheme } from '@/composables/useTheme'

const props = defineProps({
  title: { type: String, default: '工作台总览' },
  filters: { type: Object, default: () => ({ equipment: '', riskLevel: '' }) },
  roleLabel: { type: String, default: '' },
  filterable: { type: Boolean, default: true },
  mobileNav: { type: Boolean, default: false },
  subtitle: { type: String, default: '' }
})

const emit = defineEmits(['apply-filters', 'refresh', 'toggle-mobile-nav'])
const draft = reactive({ equipment: '', riskLevel: '' })
const { theme, toggleTheme } = useTheme()

watch(
  () => props.filters,
  (filters) => Object.assign(draft, { equipment: filters?.equipment || '', riskLevel: filters?.riskLevel || '' }),
  { immediate: true, deep: true }
)

function applyFilters() {
  emit('apply-filters', { equipment: draft.equipment.trim(), riskLevel: draft.riskLevel })
}
</script>

<template>
  <header class="workbench-header">
    <button v-if="mobileNav" type="button" class="mobile-nav-toggle" aria-label="打开导航菜单" @click="emit('toggle-mobile-nav')">☰</button>
    <div class="header-title">
      <span class="header-kicker">S4J 安全分析 <i aria-hidden="true">›</i> {{ title }}</span>
      <h1>{{ title }}</h1>
      <p v-if="subtitle" class="header-subtitle">{{ subtitle }}</p>
    </div>
    <div v-if="$slots.badge" class="header-badge"><slot name="badge" /></div>
    <div v-if="filterable" class="header-filters">
      <label>
        <span class="sr-only">设备筛选</span>
        <input v-model="draft.equipment" aria-label="设备筛选" placeholder="设备关键词" @keyup.enter="applyFilters" />
      </label>
      <label>
        <span class="sr-only">风险等级</span>
        <select v-model="draft.riskLevel" aria-label="风险等级" @change="applyFilters">
          <option value="">全部风险</option>
          <option value="重大风险">重大风险</option>
          <option value="较大风险">较大风险</option>
          <option value="一般风险">一般风险</option>
          <option value="低风险">低风险</option>
        </select>
      </label>
      <button type="button" @click="applyFilters">应用筛选</button>
      <button type="button" @click="emit('refresh')">刷新</button>
      <span v-if="roleLabel" class="role-chip">{{ roleLabel }}</span>
    </div>
    <div v-else class="header-trailing">
      <span v-if="roleLabel" class="role-chip">{{ roleLabel }}</span>
    </div>
    <button type="button" class="theme-toggle" :aria-label="`切换到${theme === 'dark' ? '亮色' : '暗色'}主题`" @click="toggleTheme">
      <span class="theme-toggle__dot" aria-hidden="true" />
      {{ theme === 'dark' ? '暗色' : '亮色' }}
    </button>
  </header>
</template>

<style scoped>
.workbench-header { min-height: 72px; display: flex; align-items: center; justify-content: space-between; gap: 18px; padding: 10px 20px; border-bottom: 1px solid var(--s4j-border); background: color-mix(in srgb, var(--s4j-surface) 92%, transparent); }
.mobile-nav-toggle { flex: 0 0 auto; min-width: 44px; min-height: 44px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-primary); font-size: var(--s4j-text-2xl); cursor: pointer; }
.header-title { flex: 0 1 auto; min-width: 150px; }
.header-title h1 { margin: 2px 0 0; overflow: hidden; color: var(--s4j-text-primary); font-size:var(--s4j-text-2xl); font-weight: var(--s4j-font-weight-bold); letter-spacing: -0.01em; line-height: 1.3; text-overflow: ellipsis; white-space: nowrap; }
.header-subtitle { margin: 2px 0 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.3; }
.header-badge { display: inline-flex; align-items: center; min-height: 28px; padding: 0 10px; border: 1px solid color-mix(in srgb, var(--s4j-accent) 38%, transparent); border-radius: 999px; color: var(--s4j-accent); background: var(--s4j-accent-bg); font-size: var(--s4j-text-sm); white-space: nowrap; }
/* 面包屑层级：品牌 › 当前视图 */
.header-kicker { color: var(--s4j-text-muted); font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); letter-spacing: .08em; }
.header-kicker i { font-style: normal; margin: 0 4px; color: var(--s4j-accent); }
.header-filters { min-width: 0; display: flex; align-items: center; justify-content: flex-end; gap: 8px; }
.header-filters label { min-width: 0; }
.header-filters input,.header-filters select,.header-filters button { min-height: 40px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); padding: 0 11px; background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-primary); font-size:var(--s4j-text-md); transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo); }
.header-filters input { width: clamp(120px, 13vw, 170px); }
.header-filters select { max-width: 126px; }
.header-filters select option { background: var(--s4j-surface); }
.header-filters button { cursor: pointer; white-space: nowrap; }
.header-filters input:hover,.header-filters select:hover { border-color: var(--s4j-border-hover); }
.header-filters input:focus-visible,.header-filters select:focus-visible,.header-filters button:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.role-chip { flex: 0 0 auto; padding: 8px 11px; border-radius: 999px; background: var(--s4j-accent-bg); color: var(--s4j-accent); font-size:var(--s4j-text-base); white-space: nowrap; }
.header-trailing { display: flex; align-items: center; gap: 8px; }
.theme-toggle { flex: 0 0 auto; min-height: 40px; display: inline-flex; align-items: center; gap: 8px; border: 1px solid var(--s4j-border); border-radius: 999px; padding: 0 12px; background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-secondary); font-size:var(--s4j-text-base); cursor: pointer; white-space: nowrap; transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo); }
.theme-toggle:hover { color: var(--s4j-text-primary); border-color: var(--s4j-border-hover); }
.theme-toggle:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.theme-toggle__dot { width: 8px; height: 8px; border-radius: 50%; background: var(--s4j-accent); }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
@media (max-width: 1080px) { .header-kicker { display: none; }.header-title { min-width: 120px; }.role-chip { max-width: 100px; overflow: hidden; text-overflow: ellipsis; } }
</style>
