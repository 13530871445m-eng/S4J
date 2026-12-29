<script setup>
import { onMounted, ref } from 'vue'
import { useAccount } from '@/stores/account.js'
import { listMeasures, updateMeasure } from '@/features/specialGas/services/specialGasApi.js'
import { notifyCaught, notifySuccess } from '@/services/notify.js'

const account = useAccount()
const domain = ref('special-gas')
const status = ref('')
const items = ref([])
const summary = ref({})
const loading = ref(false)
const drafts = ref({})

async function load() {
  loading.value = true
  try {
    const result = await listMeasures({ domain: domain.value, status: status.value })
    items.value = result?.items || result?.measures || []
    summary.value = result?.summary || {}
  } catch (error) {
    notifyCaught(error, '全局整改清单读取失败')
  } finally {
    loading.value = false
  }
}

async function closeMeasure(item) {
  const verifyMethod = String(drafts.value[item.id] || '').trim()
  try {
    await updateMeasure(item.id, { status: '已闭环', verifyMethod })
    notifySuccess('整改项已闭环')
    await load()
  } catch (error) {
    notifyCaught(error, '闭环失败，已闭环必须填写验证方法')
  }
}

onMounted(load)
</script>

<template>
  <section class="measures-board" aria-labelledby="measures-board-title">
    <h2 id="measures-board-title">全局整改闭环</h2>
    <div class="filters">
      <label for="measure-domain">来源领域</label>
      <select id="measure-domain" v-model="domain" @change="load">
        <option value="">全部</option>
        <option value="special-gas">特气诊断</option>
        <option value="accident">事故</option>
        <option value="risk-point">风险点</option>
      </select>
      <label for="measure-status">状态</label>
      <select id="measure-status" v-model="status" @change="load">
        <option value="">全部</option>
        <option value="待办">待办</option>
        <option value="进行中">进行中</option>
        <option value="已闭环">已闭环</option>
      </select>
    </div>
    <p v-if="loading">正在读取整改项…</p>
    <p v-else-if="!items.length">当前筛选下没有整改项。</p>
    <article v-for="item in items" :key="item.id" class="measure-card">
      <strong>{{ item.content || item.id }}</strong>
      <p>状态：{{ item.status || '待办' }} · 来源：{{ item.sourceDomain === 'special-gas' ? '特气诊断' : (item.sourceDomain || '未标记') }}</p>
      <template v-if="account.hasPermission('data.edit') && item.status !== '已闭环'">
        <label :for="`verify-${item.id}`">验证方法</label>
        <input :id="`verify-${item.id}`" v-model="drafts[item.id]" type="text" />
        <button type="button" @click="closeMeasure(item)">推进至已闭环</button>
      </template>
    </article>
  </section>
</template>

<style scoped>
.measures-board { display: grid; gap: 12px; }
.filters { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; }
label { font-size: 16px; }
select, input { min-height: 44px; font-size: 16px; padding: 0 10px; }
.measure-card { display: grid; gap: 8px; padding: 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); }
button { min-height: 40px; }
</style>
