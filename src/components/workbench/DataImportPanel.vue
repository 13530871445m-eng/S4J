<script setup>
import { ref } from 'vue'
import { notifyError, notifySuccess } from '@/services/notify.js'
import { useWorkspaceImportStore } from '@/stores/workspaceImport.js'

const props = defineProps({
  modelValue: { type: Boolean, default: false },
  inline: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue', 'imported'])
const fileInput = ref(null)
const store = useWorkspaceImportStore()

function close() {
  emit('update:modelValue', false)
}

async function importFile(event) {
  const file = event.target.files?.[0]
  if (!file) return
  try {
    const result = await store.importFile(file)
    const count = result?.count || 0
    notifySuccess(`已导入 ${count} 条事故数据`)
    emit('imported', count)
    close()
  } catch (error) {
    notifyError(error?.message || '数据文件解析失败')
  } finally {
    if (event.target) event.target.value = ''
  }
}
</script>

<template>
  <div v-if="modelValue || inline" :class="inline ? 'tool-inline' : 'tool-overlay'" @click.self="!inline && close()">
    <section class="tool-dialog" aria-labelledby="data-import-title">
      <header>
        <div><span>系统与数据管理</span><h2 id="data-import-title">事故数据导入</h2></div>
        <button v-if="!inline" type="button" aria-label="关闭数据导入" @click="close">×</button>
      </header>
      <div class="tool-body">
        <p>选择 Excel 文件后才加载兼容解析模块；默认工作台不会加载 XLSX 或旧数据 store。</p>
        <p>导入按事故 ID 写入运行库。相同 ID 会覆盖当前运行库档案，包括尚未回写正式快照的原因、车间和 AcciMap 修订。导入不会改写 <code>server/workspace/accidents.json</code>。</p>
        <input ref="fileInput" class="visually-hidden" type="file" accept=".xlsx,.xls" @change="importFile" />
        <button class="primary" type="button" :disabled="store.loading" @click="fileInput?.click()">
          {{ store.loading ? '正在解析…' : '选择 Excel 文件' }}
        </button>
      </div>
    </section>
  </div>
</template>

<style scoped>
.tool-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); display: grid; place-items: center; padding: 24px; background: var(--s4j-scrim); }
.tool-inline { width: 100%; padding: 20px 24px 28px; }
.tool-dialog { width: min(560px, 94vw); border: 1px solid var(--s4j-border); border-radius: 18px; background: var(--s4j-surface); color: var(--s4j-text-primary); box-shadow: var(--s4j-shadow-panel); }
.tool-inline .tool-dialog { width: 100%; max-width: 820px; margin: 0 auto; box-shadow: var(--s4j-shadow-card); }
header { display: flex; align-items: flex-start; justify-content: space-between; gap: 16px; padding: 18px 20px; border-bottom: 1px solid var(--s4j-border); }
header span { color: var(--s4j-accent-hover); font-size:var(--s4j-text-base); } h2 { margin: 4px 0 0; font-size:var(--s4j-text-2xl); }
header button { min-width: 40px; min-height: 40px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: inherit; background: transparent; font-size:var(--s4j-text-2xl); cursor: pointer; }
.tool-body { padding: 22px; } p { margin: 0 0 18px; color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); line-height: 1.65; }
.primary { min-height: 42px; border: 0; border-radius: var(--s4j-radius-control); padding: 0 18px; color: var(--s4j-surface-muted); background: var(--s4j-accent-soft); font-weight: 800; cursor: pointer; }
.visually-hidden { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); }
</style>
