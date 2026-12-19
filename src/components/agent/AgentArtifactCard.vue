<script setup>
import { computed } from 'vue'

const props = defineProps({
  artifact: { type: Object, required: true }
})

const sizeLabel = computed(() => {
  const bytes = Number(props.artifact?.size)
  if (!Number.isFinite(bytes) || bytes < 0) return '—'
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
})

const downloadUrl = computed(() => `/api/agent/artifacts/${encodeURIComponent(props.artifact?.id || '')}`)

const kindLabel = computed(() => {
  const map = { report: '分析报告', graph: '因果图', dataset: '数据集', model: '模型' }
  const raw = props.artifact?.kind || '制品'
  const label = map[raw] || raw
  return label === raw ? raw : `${label} (${raw})`
})

const expiresLabel = computed(() => {
  if (!props.artifact?.expiresAt) return '永久'
  try {
    return new Date(props.artifact.expiresAt).toLocaleString('zh-CN')
  } catch {
    return props.artifact.expiresAt
  }
})
</script>

<template>
  <article class="agent-artifact-card" role="listitem" :data-testid="`artifact-${artifact.id}`">
    <header class="artifact-header">
      <span class="artifact-kind">{{ kindLabel }}</span>
      <span class="artifact-mime">{{ artifact.mimeType || '未知类型' }}</span>
    </header>
    <dl class="artifact-meta">
      <div class="meta-row">
        <dt>大小</dt>
        <dd>{{ sizeLabel }}</dd>
      </div>
      <div class="meta-row">
        <dt>过期时间</dt>
        <dd>{{ expiresLabel }}</dd>
      </div>
    </dl>
    <div class="artifact-actions">
      <a
        class="artifact-download"
        data-testid="artifact-download"
        :href="downloadUrl"
        download
        aria-label="下载制品"
      >下载</a>
    </div>
  </article>
</template>

<style scoped>
.agent-artifact-card {
  padding: 10px 12px;
  border: 1px solid var(--s4j-border);
  border-radius: var(--s4j-radius-control);
  background: color-mix(in srgb, var(--s4j-surface) 60%, transparent);
}
.artifact-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 6px;
}
.artifact-kind {
  font-size:var(--s4j-text-base);
  font-weight: 600;
  color: var(--s4j-text-primary);
}
.artifact-mime {
  font-size:var(--s4j-text-xs);
  color: var(--s4j-text-secondary);
  font-family: var(--s4j-font-mono);
}
.artifact-meta {
  margin: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}
.meta-row {
  display: flex;
  justify-content: space-between;
  font-size:var(--s4j-text-sm);
}
.meta-row dt {
  color: var(--s4j-text-secondary);
}
.meta-row dd {
  margin: 0;
  color: var(--s4j-text-primary);
}
.artifact-actions {
  margin-top: 8px;
  display: flex;
  gap: 8px;
}
.artifact-download {
  display: inline-block;
  padding: 4px 12px;
  border: 1px solid color-mix(in srgb, var(--s4j-accent) 40%, transparent);
  border-radius: var(--s4j-radius-control);
  background: var(--s4j-accent-bg);
  color: var(--s4j-accent-soft);
  font-size:var(--s4j-text-sm);
  text-decoration: none;
  cursor: pointer;
}
.artifact-download:hover,
.artifact-download:focus-visible {
  background: color-mix(in srgb, var(--s4j-accent) 22%, transparent);
  outline: none;
}
</style>
