<script setup>
defineProps({
  /** 表格标题；留空且不传 #title 插槽时不渲染标题行 */
  title: { type: String, default: '' },
  /** 表格最小宽度（超出容器出现横向滚动） */
  minWidth: { type: String, default: '680px' }
})
</script>

<template>
  <section class="s4j-data-table">
    <h3 v-if="title || $slots.title" class="s4j-data-table__title"><slot name="title">{{ title }}</slot></h3>
    <div class="s4j-data-table__scroll">
      <table class="s4j-data-table__table" :style="{ minWidth }"><slot /></table>
    </div>
  </section>
</template>

<!-- 有意不使用 scoped：thead/tbody 由父组件通过插槽传入，保留父级 scope，
     此处用 s4j-data-table 前缀做命名空间，统一承载横滚 + sticky 表头 + 基础排版 -->
<style>
.s4j-data-table { display: grid; gap: 10px; }
.s4j-data-table__title { margin: 0; font-size:var(--s4j-text-lg); font-weight: var(--s4j-font-weight-bold); letter-spacing: -0.01em; }
.s4j-data-table__scroll { overflow: auto; }
.s4j-data-table__table { width: 100%; border-collapse: collapse; font-size:var(--s4j-text-md); }
.s4j-data-table__table th,
.s4j-data-table__table td { padding: 10px; border-bottom: 1px solid var(--s4j-border); text-align: left; vertical-align: top; font-variant-numeric: tabular-nums; }
/* 表头：大写标签风格（中文不受 text-transform 影响，仅拉丁字符生效） */
.s4j-data-table__table th { position: sticky; top: 0; z-index: 1; color: var(--s4j-text-secondary); font-size:var(--s4j-text-sm); font-weight: var(--s4j-font-weight-medium); letter-spacing: 0.05em; text-transform: uppercase; background: var(--s4j-surface); }
.s4j-data-table__table tbody tr { transition: background var(--s4j-duration-fast) var(--s4j-ease-expo); }
.s4j-data-table__table tbody tr:hover { background: var(--s4j-surface-overlay); }
</style>
