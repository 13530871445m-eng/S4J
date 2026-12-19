<script setup>
import { onMounted, reactive, ref } from 'vue'
import { createRiskPoint, deleteRiskPoint, fetchRiskPoints } from '@/services/backendApi.js'
import { notifyError, notifySuccess } from '@/services/notify.js'
import S4jButton from '@/components/ui/S4jButton.vue'
import S4jFormField from '@/components/ui/S4jFormField.vue'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'

defineProps({
  modelValue: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: false }
})
const emit = defineEmits(['update:modelValue'])
const items = ref([])
const error = ref('')
const form = reactive({ id: '', name: '', threat: '', barrier: '', consequence: '' })

async function load() {
  error.value = ''
  try {
    const result = await fetchRiskPoints()
    items.value = result.items || []
  } catch (cause) {
    error.value = cause?.message || '风险点加载失败'
  }
}

async function save() {
  if (!form.id || !form.name) {
    notifyError('风险点 ID 和名称不能为空')
    return
  }
  try {
    await createRiskPoint({
      id: form.id,
      name: form.name,
      bowtieLeft: {
        threats: form.threat ? [{ label: form.threat }] : [],
        barriers: form.barrier ? [{ label: form.barrier }] : []
      },
      consequence: form.consequence
    })
    notifySuccess('风险点已保存')
    form.id = ''
    form.name = ''
    form.threat = ''
    form.barrier = ''
    form.consequence = ''
    await load()
  } catch (cause) {
    notifyError(cause?.message || '风险点保存失败')
  }
}

async function remove(id) {
  try {
    await deleteRiskPoint(id)
    notifySuccess('风险点已删除')
    await load()
  } catch (cause) {
    notifyError(cause?.message || '风险点删除失败')
  }
}

onMounted(load)
</script>

<template>
  <div v-if="modelValue" class="tool-overlay" @click.self="emit('update:modelValue', false)">
    <section class="tool-dialog" aria-labelledby="risk-point-title">
      <header>
        <div><span>高级工具</span><h2 id="risk-point-title">风险点与 Bow-tie 左侧</h2></div>
        <button type="button" aria-label="关闭风险点编辑" @click="emit('update:modelValue', false)">×</button>
      </header>
      <p>在此维护风险点、威胁和预防屏障。结果用于管控清单，不替代现场 Bow-tie 工作坊。</p>
      <p v-if="error" role="alert">{{ error }}</p>
      <S4jEmptyState v-else-if="!items.length" title="还没有风险点" description="先新增一条风险点，再补充威胁和屏障。" />
      <ul v-else>
        <li v-for="item in items" :key="item.id">
          <strong>{{ item.name }}</strong>
          <span>{{ item.id }}</span>
          <S4jButton v-if="canDelete" size="sm" @click="remove(item.id)">删除</S4jButton>
        </li>
      </ul>
      <S4jFormField label="风险点 ID"><input v-model="form.id" /></S4jFormField>
      <S4jFormField label="名称"><input v-model="form.name" /></S4jFormField>
      <S4jFormField label="威胁"><input v-model="form.threat" /></S4jFormField>
      <S4jFormField label="预防屏障"><input v-model="form.barrier" /></S4jFormField>
      <S4jFormField label="后果"><input v-model="form.consequence" /></S4jFormField>
      <S4jButton variant="primary" @click="save">保存风险点</S4jButton>
    </section>
  </div>
</template>

<style scoped>
.tool-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.tool-dialog { width: min(640px, 100%); max-height: 86vh; overflow: auto; display: grid; gap: 10px; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; }
.tool-dialog header, .tool-dialog li { display: flex; justify-content: space-between; align-items: center; gap: 8px; }
.tool-dialog ul { list-style: none; padding: 0; display: grid; gap: 8px; }
</style>
