<script setup>
import { onMounted, ref } from 'vue'
import { fetchCurationQueue } from '@/services/backendApi.js'
import S4jEmptyState from '@/components/ui/S4jEmptyState.vue'

defineProps({ modelValue: { type: Boolean, default: false } })
const emit = defineEmits(['update:modelValue', 'open-accident'])
const loading = ref(false)
const error = ref('')
const queue = ref({ total: 0, items: [] })

async function load() {
  loading.value = true
  error.value = ''
  try {
    queue.value = await fetchCurationQueue()
  } catch (cause) {
    error.value = cause?.message || '补全队列加载失败'
  } finally {
    loading.value = false
  }
}

onMounted(load)
</script>

<template>
  <div v-if="modelValue" class="tool-overlay" @click.self="emit('update:modelValue', false)">
    <section class="tool-dialog" aria-labelledby="curation-queue-title">
      <header>
        <div><span>高级工具</span><h2 id="curation-queue-title">事故档案补全队列</h2></div>
        <button type="button" aria-label="关闭补全队列" @click="emit('update:modelValue', false)">×</button>
      </header>
      <p>列出缺少 AcciMap 编码、间接原因，或 GB 6441 归入“其他”的事故。补全后分析结论才可复核。</p>
      <p v-if="loading">正在加载…</p>
      <p v-else-if="error" role="alert">{{ error }}</p>
      <S4jEmptyState v-else-if="!queue.items.length" title="当前没有待补全事故" description="已标注记录不会进入该队列。" />
      <ul v-else>
        <li v-for="item in queue.items" :key="item.id">
          <button type="button" @click="emit('open-accident', item.id)">
            <strong>{{ item.accidentName }}</strong>
            <span>{{ item.reasons.join('；') }}</span>
          </button>
        </li>
      </ul>
    </section>
  </div>
</template>

<style scoped>
.tool-overlay { position: fixed; inset: 0; z-index: var(--z-index-system-panel); background: var(--s4j-scrim); display: grid; place-items: center; padding: 24px; }
.tool-dialog { width: min(720px, 100%); max-height: 86vh; overflow: auto; background: var(--s4j-surface); border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-panel); padding: 18px; }
.tool-dialog header { display: flex; justify-content: space-between; align-items: center; }
.tool-dialog ul { list-style: none; padding: 0; display: grid; gap: 8px; }
.tool-dialog li button { width: 100%; text-align: left; padding: 10px 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-overlay); color: inherit; cursor: pointer; }
.tool-dialog li span { display: block; color: var(--s4j-text-secondary); font-size: var(--s4j-text-sm); }
</style>
