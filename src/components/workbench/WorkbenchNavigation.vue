<script setup>
import { computed } from 'vue'
import AppInlineIcon from '@/components/AppInlineIcon.vue'
import { useAccount } from '@/stores/account'

defineProps({
  activeView: { type: String, default: 'overview' },
  collapsed: { type: Boolean, default: false },
  mobile: { type: Boolean, default: false }
})

const emit = defineEmits(['navigate', 'toggle', 'logout'])

const account = useAccount()

const navigationGroups = computed(() => [
  {
    key: 'insight',
    label: '总览',
    items: [
      { key: 'overview', label: '工作台总览', icon: 'grid_view' }
    ]
  },
  {
    key: 'analysis',
    label: '分析',
    items: [
      account.hasPermission('agent.use') && { key: 'agent', label: 'Agent 副驾', icon: 'smart_toy' },
      { key: 'search', label: '事故检索', icon: 'analytics' },
      { key: 'scenario', label: '安全场景', icon: 'route' },
      account.hasPermission('monitor.read') && { key: 'monitoring', label: '监测预警', icon: 'sensors' },
      { key: 'tools', label: '高级工具', icon: 'dataset' }
    ].filter(Boolean)
  },
  {
    key: 'special-gas-group',
    label: '特气',
    items: [
      { key: 'special-gas', label: '特气安全', icon: 'science' }
    ]
  }
].filter((group) => group.items.length))
</script>

<template>
  <aside :class="['workbench-navigation', { collapsed: collapsed && !mobile }]" aria-label="工作台主导航">
    <div class="brand" aria-label="S4J 安全分析平台">
      <span class="brand-mark" aria-hidden="true">
        <svg viewBox="0 0 32 32" class="brand-gauge">
          <circle cx="16" cy="16" r="13" class="gauge-ring" />
          <circle cx="16" cy="16" r="13" class="gauge-ticks" />
          <line x1="16" y1="16" x2="23.5" y2="8.5" class="gauge-needle" />
        </svg>
      </span>
      <div class="brand-copy">
        <strong>安全分析平台</strong>
        <small>S4J · v2.1</small>
      </div>
    </div>

    <nav class="navigation-items">
      <template v-for="(group, groupIndex) in navigationGroups" :key="group.key">
        <div v-if="groupIndex > 0" class="navigation-divider" aria-hidden="true" />
        <span v-if="!(collapsed && !mobile)" class="navigation-group-label">{{ group.label }}</span>
        <button
          v-for="item in group.items"
          :key="item.key"
          type="button"
          :class="{ active: activeView === item.key }"
          :aria-current="activeView === item.key ? 'page' : undefined"
          :title="collapsed && !mobile ? item.label : undefined"
          @click="emit('navigate', item.key)"
        >
          <AppInlineIcon :name="item.icon" />
          <span>{{ item.label }}</span>
        </button>
      </template>
    </nav>

    <div class="navigation-footer">
      <div class="navigation-divider" aria-hidden="true" />
      <button type="button" :title="mobile ? '收起导航' : collapsed ? '展开导航' : '折叠导航'" @click="emit('toggle')">
        <AppInlineIcon :name="collapsed && !mobile ? 'panel_left_open' : 'panel_left_close'" />
        <span>{{ mobile ? '收起导航' : collapsed ? '展开导航' : '折叠导航' }}</span>
      </button>
      <button type="button" class="logout-button" title="退出当前账号" @click="emit('logout')">
        <AppInlineIcon name="logout" />
        <span>退出登录</span>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.workbench-navigation {
  position: fixed;
  inset: 0 auto 0 0;
  z-index: var(--z-index-nav);
  width: 232px;
  display: flex;
  flex-direction: column;
  padding: 14px 10px 12px;
  border-right: 1px solid var(--s4j-border);
  background: var(--s4j-surface-muted);
  transition: width var(--s4j-duration-normal) var(--s4j-ease-expo);
}

.workbench-navigation.collapsed { width: 64px; padding: 14px 8px 12px; }
/* 品牌区：信号橙单色标 + 等宽排版（去渐变） */
.brand {
  min-height: 54px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 2px 6px 14px;
  margin-bottom: 4px;
  border-bottom: 1px solid var(--s4j-border);
  overflow: hidden;
}
.collapsed .brand { justify-content: center; padding: 2px 0 14px; }
.brand-mark {
  flex: 0 0 40px;
  height: 40px;
  display: grid;
  place-items: center;
  border: 1px solid var(--s4j-accent-border);
  border-radius: var(--s4j-radius-card);
  background: var(--s4j-accent-bg);
  box-shadow: inset 0 1px 0 var(--s4j-highlight-line);
}
.brand-gauge { width: 24px; height: 24px; }
.gauge-ring { fill: none; stroke: var(--s4j-border-strong); stroke-width: 1.5; }
.gauge-ticks { fill: none; stroke: var(--s4j-accent); stroke-width: 3; stroke-dasharray: 1px 7.2px; opacity: .92; }
.gauge-needle { stroke: var(--s4j-accent); stroke-width: 2; stroke-linecap: round; }
.brand-copy { min-width: 0; display: grid; gap: 2px; }
.brand-copy strong {
  color: var(--s4j-text-primary);
  font-size: var(--s4j-text-md);
  font-weight: var(--s4j-font-weight-bold);
  letter-spacing: .01em;
  line-height: 1.2;
  white-space: nowrap;
}
.brand-copy small {
  color: var(--s4j-text-muted);
  font-family: var(--s4j-font-mono);
  font-size: var(--s4j-text-xs);
  letter-spacing: .08em;
  white-space: nowrap;
}
.navigation-items {
  display: grid;
  gap: 4px;
  padding-top: 8px;
  overflow-y: auto;
}
.navigation-footer { display: grid; gap: 4px; margin-top: auto; padding-top: 6px; }
.navigation-group-label {
  padding: 4px 11px 2px;
  color: var(--s4j-text-muted);
  font-size: var(--s4j-text-xs);
  font-family: var(--s4j-font-mono);
  letter-spacing: .08em;
  text-transform: uppercase;
}
.navigation-divider { height: 1px; margin: 4px 6px; background: var(--s4j-border); }
button {
  position: relative;
  min-height: 42px;
  display: flex;
  align-items: center;
  gap: 11px;
  width: 100%;
  border: 1px solid transparent;
  border-radius: var(--s4j-radius-control);
  padding: 0 11px;
  color: var(--s4j-text-soft);
  background: transparent;
  cursor: pointer;
  text-align: left;
  font-size: var(--s4j-text-md);
  font-weight: var(--s4j-font-weight-medium);
  transition: color var(--s4j-duration-fast) var(--s4j-ease-expo), background var(--s4j-duration-fast) var(--s4j-ease-expo), border-color var(--s4j-duration-fast) var(--s4j-ease-expo);
}
.collapsed button { justify-content: center; padding: 0; }
button :deep(svg) { flex: 0 0 19px; width: 19px; height: 19px; color: inherit; }
button:hover { color: var(--s4j-text-primary); background: var(--s4j-surface-hover); }
button:focus-visible { outline: none; color: var(--s4j-text-primary); box-shadow: var(--s4j-focus-ring); }
/* 激活态：左侧 3px 信号橙指示条 + 主色软底 + 细描边 */
button::before {
  content: '';
  position: absolute;
  left: -1px;
  top: 50%;
  height: 0;
  width: 3px;
  border-radius: 2px;
  background: var(--s4j-accent);
  transform: translateY(-50%);
  transition: height var(--s4j-duration-normal) var(--s4j-ease-expo);
}
button.active {
  color: var(--s4j-text-primary);
  border-color: var(--s4j-accent-border);
  background: var(--s4j-accent-bg);
  box-shadow: inset 0 1px 0 var(--s4j-highlight-line);
}
button.active :deep(svg) { color: var(--s4j-accent); }
button.active::before { height: 58%; }
.logout-button:hover { color: var(--risk-high); background: color-mix(in srgb, var(--s4j-danger) 10%, transparent); }
.collapsed .brand-copy, .collapsed button span {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
