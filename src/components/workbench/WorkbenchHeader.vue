<script setup>
import { computed, reactive, watch } from 'vue'
import AppInlineIcon from '@/components/AppInlineIcon.vue'
import { useTheme } from '@/composables/useTheme'

const props = defineProps({
  title: { type: String, default: '特气诊断' },
  filters: { type: Object, default: () => ({ equipment: '', riskLevel: '' }) },
  roleLabel: { type: String, default: '' },
  filterable: { type: Boolean, default: true },
  mobileNav: { type: Boolean, default: false },
  subtitle: { type: String, default: '' },
  showCopilot: { type: Boolean, default: false },
  copilotActive: { type: Boolean, default: false }
})

const emit = defineEmits(['apply-filters', 'refresh', 'toggle-mobile-nav', 'open-copilot'])
const draft = reactive({ equipment: '', riskLevel: '' })
const { theme, toggleTheme } = useTheme()

const hasActiveFilters = computed(() => Boolean(draft.equipment.trim() || draft.riskLevel))

watch(
  () => props.filters,
  (filters) => Object.assign(draft, { equipment: filters?.equipment || '', riskLevel: filters?.riskLevel || '' }),
  { immediate: true, deep: true }
)

function applyFilters() {
  emit('apply-filters', { equipment: draft.equipment.trim(), riskLevel: draft.riskLevel })
}

function clearFilters() {
  draft.equipment = ''
  draft.riskLevel = ''
  emit('apply-filters', { equipment: '', riskLevel: '' })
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
      <label class="search-field">
        <span class="sr-only">设备筛选</span>
        <AppInlineIcon name="search" class="search-field__icon" />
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
      <button type="button" class="filter-apply-btn" @click="applyFilters">应用筛选</button>
      <button v-if="hasActiveFilters" type="button" class="filter-clear-btn" aria-label="清空筛选条件" @click="clearFilters">
        <AppInlineIcon name="close" />
        <span>清空</span>
      </button>
      <button type="button" class="filter-refresh-btn" @click="emit('refresh')">
        <AppInlineIcon name="refresh" />
        <span>刷新</span>
      </button>
      <span v-if="roleLabel" class="role-chip"><i class="role-chip__dot" aria-hidden="true" />{{ roleLabel }}</span>
    </div>
    <div v-else class="header-trailing">
      <span v-if="roleLabel" class="role-chip"><i class="role-chip__dot" aria-hidden="true" />{{ roleLabel }}</span>
    </div>
    <button
      v-if="showCopilot"
      type="button"
      :class="['copilot-trigger', { active: copilotActive }]"
      :aria-pressed="copilotActive"
      data-action="toggle-copilot"
      @click="emit('open-copilot')"
    >
      <AppInlineIcon name="smart_toy" class="copilot-trigger__icon" />
      <span>{{ copilotActive ? '返回工作台' : 'AI 副驾' }}</span>
    </button>
    <button type="button" class="theme-toggle" :aria-label="`切换到${theme === 'dark' ? '亮色' : '暗色'}主题`" @click="toggleTheme">
      <AppInlineIcon :name="theme === 'dark' ? 'moon' : 'sun'" class="theme-toggle__icon" />
      <span>{{ theme === 'dark' ? '暗色' : '亮色' }}</span>
    </button>
  </header>
</template>

<style scoped>
.workbench-header {
  flex: 0 0 auto;
  min-height: 72px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 10px 22px;
  border-bottom: 1px solid var(--s4j-border);
  background: var(--s4j-surface-header);
  backdrop-filter: blur(12px);
  box-shadow: inset 0 -1px 0 var(--s4j-highlight-line);
}
.mobile-nav-toggle {
  flex: 0 0 auto;
  min-width: 44px;
  min-height: 44px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-surface-card);
  color: var(--s4j-text-primary);
  font-size: var(--s4j-text-2xl);
  cursor: pointer;
}
.header-title { flex: 1 1 auto; min-width: 150px; }
.header-title h1 {
  margin: 2px 0 0;
  overflow: hidden;
  color: var(--s4j-text-primary);
  font-size: var(--s4j-text-2xl);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: -0.015em;
  line-height: 1.28;
  text-overflow: ellipsis;
  white-space: nowrap;
}
.header-subtitle { margin: 2px 0 0; color: var(--s4j-text-secondary); font-size: var(--s4j-text-base); line-height: 1.3; }
.header-badge {
  display: inline-flex;
  align-items: center;
  min-height: 28px;
  padding: 0 10px;
  border: 1px solid var(--s4j-accent-border);
  border-radius: 999px;
  color: var(--s4j-accent);
  background: var(--s4j-accent-bg);
  font-size: var(--s4j-text-sm);
  white-space: nowrap;
}
/* 面包屑层级：品牌 › 当前视图 */
.header-kicker { color: var(--s4j-text-muted); font-family: var(--s4j-font-mono); font-size: var(--s4j-text-xs); letter-spacing: .08em; }
.header-kicker i { font-style: normal; margin: 0 4px; color: var(--s4j-accent); }
.header-filters { min-width: 0; display: flex; flex-wrap: nowrap; align-items: center; justify-content: flex-end; gap: 8px; }
.header-filters label { flex: 0 0 auto; min-width: 0; }
.search-field { position: relative; display: flex; align-items: center; }
.search-field__icon {
  position: absolute;
  left: 11px;
  width: 15px;
  height: 15px;
  color: var(--s4j-text-muted);
  pointer-events: none;
}
.header-filters input, .header-filters select, .header-filters button {
  min-height: 38px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  padding: 0 11px;
  background: var(--s4j-surface-muted);
  color: var(--s4j-text-primary);
  font-size: var(--s4j-text-base);
  transition: border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), color var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.header-filters input { width: clamp(136px, 14vw, 190px); padding-left: 32px; }
.header-filters input::placeholder { color: var(--s4j-text-muted); }
.header-filters select { min-width: 108px; max-width: 132px; cursor: pointer; white-space: nowrap; }
.header-filters select option { background: var(--s4j-surface); color: var(--s4j-text-primary); }
.header-filters button {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  cursor: pointer;
  white-space: nowrap;
  font-weight: var(--s4j-font-weight-medium);
}
.header-filters button :deep(svg) { width: 15px; height: 15px; }
.header-filters .filter-apply-btn {
  border-color: transparent;
  background: var(--s4j-accent);
  color: var(--s4j-accent-contrast);
  padding: 0 13px;
}
.header-filters .filter-apply-btn:hover { background: var(--s4j-accent-hover); }
.header-filters .filter-refresh-btn { background: var(--s4j-surface-card); color: var(--s4j-text-soft); }
.header-filters .filter-refresh-btn:hover { border-color: var(--s4j-border-hover); color: var(--s4j-text-primary); background: var(--s4j-surface-hover); }
.header-filters .filter-clear-btn {
  border-color: var(--s4j-accent-border);
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
}
.header-filters .filter-clear-btn:hover { border-color: var(--s4j-accent); }
.header-filters input:hover, .header-filters select:hover { border-color: var(--s4j-border-hover); }
.header-filters input:focus-visible, .header-filters select:focus-visible, .header-filters button:focus-visible { outline: none; border-color: var(--s4j-accent); box-shadow: var(--s4j-focus-ring); }
.role-chip {
  flex: 0 0 auto;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 6px 11px;
  border: 1px solid var(--s4j-accent-border);
  border-radius: 999px;
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-medium);
  white-space: nowrap;
}
.role-chip__dot { width: 6px; height: 6px; border-radius: 50%; background: var(--s4j-accent); }
.header-trailing { display: flex; align-items: center; gap: 8px; }
.copilot-trigger {
  flex: 0 0 auto;
  min-height: 38px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: 1px solid var(--s4j-accent-border);
  border-radius: 999px;
  padding: 0 13px;
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.copilot-trigger:hover, .copilot-trigger.active {
  border-color: var(--s4j-accent);
  background: var(--s4j-accent);
  color: var(--s4j-accent-contrast);
}
.copilot-trigger:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.copilot-trigger__icon { width: 15px; height: 15px; }
.theme-toggle {
  flex: 0 0 auto;
  min-height: 38px;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  border: 1px solid var(--s4j-border);
  border-radius: 999px;
  padding: 0 12px;
  background: var(--s4j-surface-card);
  color: var(--s4j-text-secondary);
  font-size: var(--s4j-text-sm);
  font-weight: var(--s4j-font-weight-medium);
  cursor: pointer;
  white-space: nowrap;
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.theme-toggle:hover { color: var(--s4j-text-primary); border-color: var(--s4j-border-hover); background: var(--s4j-surface-hover); }
.theme-toggle:focus-visible { outline: none; box-shadow: var(--s4j-focus-ring); }
.theme-toggle__icon { width: 15px; height: 15px; color: var(--s4j-accent); }
.sr-only { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0,0,0,0); white-space: nowrap; }
@media (max-width: 1240px) {
  .workbench-header { flex-wrap: wrap; row-gap: 10px; }
  .header-filters { flex-wrap: wrap; justify-content: flex-start; }
}
@media (max-width: 1080px) {
  .header-kicker { display: none; }
  .header-title { min-width: 110px; }
  .role-chip { max-width: 100px; overflow: hidden; text-overflow: ellipsis; }
}
@media (max-width: 720px) {
  .workbench-header { padding: 10px 14px; gap: 10px; flex-wrap: wrap; }
  .header-filters { flex-wrap: wrap; justify-content: flex-start; width: 100%; }
}
</style>
