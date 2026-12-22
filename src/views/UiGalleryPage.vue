<script setup>
// 5.3 组件示例页：访问 #/ui-gallery 查看，作为 S4j* 组件的视觉回归基准页
import { onMounted, ref, watch } from 'vue'
import { useTheme } from '@/composables/useTheme'
import S4jCard from '@/components/ui/S4jCard.vue'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jStatus from '@/components/ui/S4jStatus.vue'
import S4jPanel from '@/components/ui/S4jPanel.vue'
import S4jLoading from '@/components/ui/S4jLoading.vue'
import S4jSkeleton from '@/components/ui/S4jSkeleton.vue'
import S4jMetricCard from '@/components/ui/S4jMetricCard.vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'
import S4jFormField from '@/components/ui/S4jFormField.vue'
import S4jDataTable from '@/components/ui/S4jDataTable.vue'
import S4jDrawer from '@/components/ui/S4jDrawer.vue'
import S4jConfirmDialog from '@/components/ui/S4jConfirmDialog.vue'
import { notifySuccess } from '@/services/notify.js'

const drawerOpen = ref(false)
const confirmOpen = ref(false)
const loadingButton = ref(false)

function simulateLoading() {
  loadingButton.value = true
  setTimeout(() => { loadingButton.value = false }, 1600)
}

// ---------- Design Tokens 可视化区块（阶段 0） ----------
const { theme, toggleTheme } = useTheme()

const COLOR_GROUPS = [
  {
    title: '基础色',
    tokens: ['--s4j-bg', '--s4j-surface', '--s4j-surface-elevated', '--s4j-surface-muted',
      '--s4j-text-primary', '--s4j-text-soft', '--s4j-text-secondary', '--s4j-text-muted'],
  },
  {
    title: '主色 / 高亮',
    tokens: ['--s4j-accent', '--s4j-accent-hover', '--s4j-accent-soft', '--s4j-accent-contrast',
      '--s4j-accent-bg', '--s4j-highlight-line', '--s4j-instrument-label'],
  },
  {
    title: '风险四级 + 语义色',
    tokens: ['--risk-low', '--risk-medium', '--risk-high', '--risk-extreme',
      '--s4j-success', '--s4j-warning', '--s4j-danger', '--s4j-info'],
  },
]

// §1.1 映射表静态参照（双主题对照用）
const COLOR_REFERENCE = [
  ['--s4j-bg', '#1c1b1a', '#f7f6f3'],
  ['--s4j-surface', '#2a2927', '#ffffff'],
  ['--s4j-surface-elevated', '#353331', '#ffffff'],
  ['--s4j-surface-muted', '#242321', '#f1efea'],
  ['--s4j-text-primary', '#f5f4f1', '#26251f'],
  ['--s4j-text-secondary', '#b8b5af', '#5f5e5a'],
  ['--s4j-text-muted', '#8a8781', '#8a8781'],
  ['--s4j-text-soft', '#d6d3cc', '#44423c'],
  ['--s4j-accent', '#e06638', '#c4532a'],
  ['--s4j-accent-hover', '#eb7a4e', '#a8431d'],
  ['--s4j-accent-soft', '#f4b393', '#9a3e1a'],
  ['--s4j-accent-contrast', '#1c1b1a', '#ffffff'],
  ['--risk-low', '#639922', '#55851c'],
  ['--risk-medium', '#ef9f27', '#d88a15'],
  ['--risk-high', '#d85a30', '#c24a22'],
  ['--risk-extreme', '#a32d2d', '#8f2424'],
]

const FONT_SCALE = [
  ['--s4j-text-xs', '11px'], ['--s4j-text-sm', '12px'], ['--s4j-text-base', '13px'],
  ['--s4j-text-md', '14px'], ['--s4j-text-lg', '16px'], ['--s4j-text-xl', '18px 冻结档'],
  ['--s4j-text-2xl', '20px'], ['--s4j-text-3xl', '24px'], ['--s4j-text-4xl', '32px'],
]

const SPACING_SCALE = ['0.5', '1', '2', '3', '4', '5', '6', '8', '12']
const RADIUS_SCALE = [['--s4j-radius-control', '6px'], ['--s4j-radius-card', '10px'], ['--s4j-radius-panel', '12px']]

const tokenValues = ref({})
function readTokenValues() {
  const cs = getComputedStyle(document.documentElement)
  const out = {}
  for (const group of COLOR_GROUPS) {
    for (const token of group.tokens) out[token] = cs.getPropertyValue(token).trim()
  }
  tokenValues.value = out
}
onMounted(readTokenValues)
watch(theme, () => requestAnimationFrame(readTokenValues))
</script>

<template>
  <main class="ui-gallery">
    <header class="ui-gallery__header">
      <div>
        <span class="eyebrow">S4J 设计系统 · 组件基准页</span>
        <h1>UI Gallery</h1>
      </div>
      <div class="header-actions">
        <S4jButton size="sm" @click="toggleTheme">
          切换主题（当前：{{ theme === 'dark' ? '暗色' : '亮色' }}）
        </S4jButton>
        <a class="back-link" href="#/">返回工作台</a>
      </div>
    </header>

    <section class="gallery-section">
      <h2>Design Tokens v2 · 色板（当前主题实时取值）</h2>
      <div v-for="group in COLOR_GROUPS" :key="group.title" class="token-group">
        <h3>{{ group.title }}</h3>
        <div class="swatch-grid">
          <div v-for="token in group.tokens" :key="token" class="swatch">
            <span class="swatch__chip" :style="{ background: `var(${token})` }"></span>
            <code>{{ token }}</code>
            <small>{{ tokenValues[token] || '—' }}</small>
          </div>
        </div>
      </div>
      <h3>双主题对照（§1.1 映射表参照）</h3>
      <table class="ref-table">
        <thead><tr><th>令牌</th><th>暗色</th><th>亮色</th></tr></thead>
        <tbody>
          <tr v-for="[token, dark, light] in COLOR_REFERENCE" :key="token">
            <td><code>{{ token }}</code></td>
            <td><span class="swatch__chip swatch__chip--inline" :style="{ background: dark }"></span>{{ dark }}</td>
            <td><span class="swatch__chip swatch__chip--inline" :style="{ background: light }"></span>{{ light }}</td>
          </tr>
        </tbody>
      </table>
    </section>

    <section class="gallery-section">
      <h2>Design Tokens v2 · 字号阶梯 / 圆角 / 阴影 / 间距 / 等宽字</h2>
      <div class="specimen-stack">
        <div v-for="[token, note] in FONT_SCALE" :key="token" class="font-specimen">
          <code>{{ token }}</code>
          <span :style="{ fontSize: `var(${token})`, fontWeight: 700, letterSpacing: '-0.01em' }">层链化工事故系统安全分析</span>
          <small>{{ note }}</small>
        </div>
      </div>
      <div class="specimen-row">
        <div v-for="[token, note] in RADIUS_SCALE" :key="token" class="radius-specimen" :style="{ borderRadius: `var(${token})` }">
          <code>{{ token }}</code><small>{{ note }}</small>
        </div>
        <div class="shadow-specimen" style="box-shadow: var(--s4j-shadow-card)"><code>--s4j-shadow-card</code></div>
        <div class="shadow-specimen" style="box-shadow: var(--s4j-shadow-panel)"><code>--s4j-shadow-panel</code></div>
      </div>
      <div class="spacing-row">
        <div v-for="step in SPACING_SCALE" :key="step" class="spacing-specimen">
          <span class="spacing-bar" :style="{ width: `var(--s4j-space-${step})` }"></span>
          <code>space-{{ step }}</code>
        </div>
      </div>
      <div class="mono-demo">
        <span class="instrument-label">RISK-01</span>
        <span class="instrument-label">BN-INFER</span>
        <span class="instrument-label">FMEA-01</span>
        <span class="mono-nums">0123456789 · 89.5% · 2026-08-07 14:30:22</span>
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jButton</h2>
      <div class="row">
        <S4jButton>默认按钮</S4jButton>
        <S4jButton variant="primary">主要按钮</S4jButton>
        <S4jButton variant="danger">危险按钮</S4jButton>
        <S4jButton size="sm">紧凑按钮</S4jButton>
        <S4jButton disabled>禁用状态</S4jButton>
        <S4jButton :loading="loadingButton" variant="primary" @click="simulateLoading">
          {{ loadingButton ? '' : '点击模拟加载' }}
        </S4jButton>
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jToast / S4jConfirmDialog</h2>
      <div class="row">
        <S4jButton variant="primary" @click="notifySuccess('报告已开始下载')">显示成功提示</S4jButton>
        <S4jButton variant="danger" @click="confirmOpen = true">打开确认框</S4jButton>
      </div>
      <S4jConfirmDialog
        :open="confirmOpen"
        title="删除示例配置"
        message="将删除配置「主接口」。此操作只用于组件演示。"
        confirm-text="删除"
        cancel-text="取消"
        danger
        @confirm="confirmOpen = false"
        @cancel="confirmOpen = false"
      />
    </section>

    <section class="gallery-section">
      <h2>S4jStatus</h2>
      <div class="row">
        <S4jStatus tone="success" label="正常" />
        <S4jStatus tone="warning" label="预警" />
        <S4jStatus tone="danger" label="告警" />
        <S4jStatus tone="info" label="提示" />
        <S4jStatus label="中性" />
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jMetricCard</h2>
      <div class="metric-row">
        <S4jMetricCard value="128" label="历史事故样本" hint="来自 accidents 表" />
        <S4jMetricCard value="36" label="死亡人数" hint="历史记录汇总" />
        <S4jMetricCard value="89%" label="AcciMap 覆盖率" hint="114 条按真实层级达到至少 4 层" accent />
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jCard / S4jPanel</h2>
      <div class="panel-row">
        <S4jCard title="S4jCard 标题">
          卡片正文内容，承载一般信息区块。
          <template #footer>卡片脚注</template>
        </S4jCard>
        <S4jPanel title="S4jPanel 标题" eyebrow="眉标示例">
          面板正文内容，带标题栏与眉标。
          <template #tools><S4jButton size="sm">操作</S4jButton></template>
          <template #footer>面板脚注</template>
        </S4jPanel>
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jLoading / S4jSkeleton</h2>
      <div class="panel-row">
        <div class="stack">
          <S4jLoading text="正在加载…" />
          <S4jLoading inline text="行内加载" />
        </div>
        <div class="stack">
          <S4jSkeleton type="card" :rows="2" />
          <S4jSkeleton type="text" :rows="3" />
        </div>
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jEmptyState</h2>
      <S4jEmptyState title="暂无数据" description="这是一个空状态示例，可携带操作按钮。">
        <template #action><S4jButton size="sm" variant="primary">重新加载</S4jButton></template>
      </S4jEmptyState>
    </section>

    <section class="gallery-section">
      <h2>S4jFormField</h2>
      <div class="form-row">
        <S4jFormField label="设备关键词" hint="输入后回车应用筛选">
          <input class="demo-input" placeholder="设备关键词" />
        </S4jFormField>
        <S4jFormField label="风险点名称" required error="请输入风险点名称">
          <input class="demo-input" />
        </S4jFormField>
      </div>
    </section>

    <section class="gallery-section">
      <h2>S4jDataTable</h2>
      <S4jDataTable title="示例数据表" min-width="480px">
        <thead><tr><th>层级</th><th>名称</th><th>状态</th></tr></thead>
        <tbody>
          <tr><td>第 1 层</td><td>设备故障</td><td>证据可用</td></tr>
          <tr><td>第 2 层</td><td>操作失误</td><td>证据部分可用</td></tr>
        </tbody>
      </S4jDataTable>
    </section>

    <section class="gallery-section">
      <h2>S4jDrawer</h2>
      <S4jButton @click="drawerOpen = true">打开抽屉</S4jButton>
      <S4jDrawer :open="drawerOpen" title="抽屉标题" @close="drawerOpen = false">
        抽屉正文内容，自右侧滑入。
        <template #footer><S4jButton variant="primary" @click="drawerOpen = false">完成</S4jButton></template>
      </S4jDrawer>
    </section>
  </main>
</template>

<style scoped>
.ui-gallery { min-height: 100vh; padding: 28px; color: var(--s4j-text-primary); background: var(--s4j-bg); }
.ui-gallery__header { display: flex; align-items: flex-end; justify-content: space-between; margin-bottom: 24px; }
.ui-gallery__header h1 { margin: 4px 0 0; font-size:var(--s4j-text-3xl); }
.eyebrow { color: var(--s4j-accent-soft); font-size:var(--s4j-text-sm); letter-spacing: .08em; }
.back-link { color: var(--s4j-accent-soft); font-size:var(--s4j-text-md); text-decoration: none; }
.gallery-section { margin-bottom: 26px; padding: 18px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-md); background: var(--s4j-surface-overlay); }
.gallery-section h2 { margin: 0 0 14px; font-size:var(--s4j-text-lg); }
.row { display: flex; flex-wrap: wrap; align-items: center; gap: 12px; }
.metric-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(180px, 1fr)); gap: 12px; }
.panel-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); gap: 14px; }
.stack { display: grid; gap: 14px; }
.form-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(240px, 1fr)); gap: 14px; }
.demo-input { min-height: 40px; width: 100%; padding: 0 11px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-sm); background: var(--s4j-surface-overlay-strong); color: var(--s4j-text-primary); }
.header-actions { display: flex; align-items: center; gap: 14px; }
.token-group { margin-bottom: 16px; }
.token-group h3, .gallery-section h3 { margin: 14px 0 8px; font-size:var(--s4j-text-md); color: var(--s4j-text-secondary); }
.swatch-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 10px; }
.swatch { display: grid; grid-template-columns: 34px 1fr; grid-template-rows: auto auto; column-gap: 10px; align-items: center; padding: 8px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface); }
.swatch__chip { grid-row: 1 / 3; width: 34px; height: 34px; border-radius: var(--s4j-radius-control); border: 1px solid var(--s4j-border-hover); }
.swatch__chip--inline { display: inline-block; width: 14px; height: 14px; border-radius: 3px; vertical-align: -2px; margin-right: 6px; }
.swatch code { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); color: var(--s4j-text-soft); }
.swatch small { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); color: var(--s4j-text-muted); }
.ref-table { width: 100%; border-collapse: collapse; font-size:var(--s4j-text-sm); }
.ref-table th, .ref-table td { padding: 6px 10px; border: 1px solid var(--s4j-border); text-align: left; font-family: var(--s4j-font-mono); }
.ref-table th { color: var(--s4j-text-secondary); text-transform: uppercase; letter-spacing: .08em; font-size:var(--s4j-text-xs); }
.specimen-stack { display: grid; gap: 8px; margin-bottom: 16px; }
.font-specimen { display: flex; align-items: baseline; gap: 14px; padding: 6px 10px; border-bottom: 1px solid var(--s4j-border); }
.font-specimen code { min-width: 130px; font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); color: var(--s4j-text-muted); }
.font-specimen small { color: var(--s4j-text-muted); }
.specimen-row { display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 16px; }
.radius-specimen, .shadow-specimen { display: grid; place-content: center; gap: 4px; min-width: 120px; min-height: 72px; padding: 10px; border: 1px solid var(--s4j-border); background: var(--s4j-surface); text-align: center; }
.radius-specimen code, .shadow-specimen code { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); }
.spacing-row { display: flex; flex-wrap: wrap; gap: 14px; margin-bottom: 16px; }
.spacing-specimen { display: grid; gap: 4px; justify-items: start; }
.spacing-bar { height: 14px; background: var(--s4j-accent); border-radius: 2px; }
.spacing-specimen code { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); color: var(--s4j-text-muted); }
.mono-demo { display: flex; flex-wrap: wrap; align-items: center; gap: 16px; padding: 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-muted); }
.instrument-label { font-family: var(--s4j-font-mono); font-size:var(--s4j-text-xs); font-weight: 500; letter-spacing: .08em; text-transform: uppercase; color: var(--s4j-instrument-label); padding: 3px 8px; border: 1px solid var(--s4j-border); border-radius: 4px; }
.mono-nums { font-family: var(--s4j-font-mono); font-variant-numeric: tabular-nums; font-size:var(--s4j-text-base); color: var(--s4j-text-soft); }
</style>
