<template>
  <svg
    v-if="icon"
    class="app-inline-icon"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="icon.viewBox || '0 0 24 24'"
    fill="none"
    stroke="currentColor"
    stroke-width="1.8"
    stroke-linecap="round"
    stroke-linejoin="round"
    aria-hidden="true"
  >
    <component
      :is="node.tag"
      v-for="(node, index) in icon.nodes"
      :key="`${props.name}-${index}`"
      v-bind="node.attrs"
    />
  </svg>
  <span v-else class="app-inline-icon app-inline-icon--fallback" aria-hidden="true">?</span>
</template>

<script setup>
import { computed } from 'vue'

const props = defineProps({
  name: {
    type: String,
    required: true
  }
})

const ICONS = {
  visibility: {
    nodes: [
      { tag: 'path', attrs: { d: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z' } },
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } }
    ]
  },
  visibility_off: {
    nodes: [
      { tag: 'path', attrs: { d: 'M2 12s3.6-6 10-6 10 6 10 6-3.6 6-10 6-10-6-10-6Z' } },
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '3' } },
      { tag: 'path', attrs: { d: 'M4 4 20 20' } }
    ]
  },
  palette: {
    nodes: [
      { tag: 'path', attrs: { d: 'M12 3C7 3 3 6.8 3 11.3c0 3.3 2.4 6.1 5.8 6.1h1.2a1.8 1.8 0 0 1 1.8 1.8c0 1 .8 1.8 1.8 1.8 4.1 0 7.4-3.1 7.4-7 0-6-4.2-11-9-11Z' } },
      { tag: 'circle', attrs: { cx: '7.5', cy: '10', r: '1' } },
      { tag: 'circle', attrs: { cx: '10.5', cy: '7.5', r: '1' } },
      { tag: 'circle', attrs: { cx: '14', cy: '7.5', r: '1' } },
      { tag: 'circle', attrs: { cx: '16.5', cy: '10.5', r: '1' } }
    ]
  },
  bar_chart: {
    nodes: [
      { tag: 'path', attrs: { d: 'M5 19V10' } },
      { tag: 'path', attrs: { d: 'M12 19V5' } },
      { tag: 'path', attrs: { d: 'M19 19v-7' } },
      { tag: 'path', attrs: { d: 'M3 19h18' } }
    ]
  },
  psychology_alt: {
    nodes: [
      { tag: 'path', attrs: { d: 'M9 4a3 3 0 0 0-3 3v.3A3.7 3.7 0 0 0 5 14a3.7 3.7 0 0 0 5.6 3.2A3.5 3.5 0 0 0 16 17a3.5 3.5 0 0 0 3.5-3.5c0-1.4-.8-2.6-1.9-3.2A3.2 3.2 0 0 0 18 8a3 3 0 0 0-5.1-2.2A3 3 0 0 0 9 4Z' } },
      { tag: 'path', attrs: { d: 'M10 9.5h2' } },
      { tag: 'path', attrs: { d: 'M10 13h3' } },
      { tag: 'path', attrs: { d: 'M12 9.5V16' } }
    ]
  },
  sensors: {
    nodes: [
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '2' } },
      { tag: 'path', attrs: { d: 'M8.5 8.5a5 5 0 0 1 7 0' } },
      { tag: 'path', attrs: { d: 'M15.5 15.5a5 5 0 0 1-7 0' } },
      { tag: 'path', attrs: { d: 'M5 5a10 10 0 0 1 14 0' } },
      { tag: 'path', attrs: { d: 'M19 19a10 10 0 0 1-14 0' } }
    ]
  },
  science: {
    nodes: [
      { tag: 'path', attrs: { d: 'M9 3v5l-4.5 7.8A3 3 0 0 0 7.1 20h9.8a3 3 0 0 0 2.6-4.2L15 8V3' } },
      { tag: 'path', attrs: { d: 'M7 8h10' } },
      { tag: 'path', attrs: { d: 'M7.5 14h9' } }
    ]
  },
  pie_chart: {
    nodes: [
      { tag: 'path', attrs: { d: 'M12 3v9h9' } },
      { tag: 'path', attrs: { d: 'M20.5 14a8.5 8.5 0 1 1-10-10' } }
    ]
  },
  grid_view: {
    nodes: [
      { tag: 'rect', attrs: { x: '4', y: '4', width: '6', height: '6', rx: '1' } },
      { tag: 'rect', attrs: { x: '14', y: '4', width: '6', height: '6', rx: '1' } },
      { tag: 'rect', attrs: { x: '4', y: '14', width: '6', height: '6', rx: '1' } },
      { tag: 'rect', attrs: { x: '14', y: '14', width: '6', height: '6', rx: '1' } }
    ]
  },
  smart_toy: {
    nodes: [
      { tag: 'path', attrs: { d: 'M12 8V4H8' } },
      { tag: 'path', attrs: { d: 'M4 8a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2h-3v2a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2v-2H4a2 2 0 0 1-2-2V8Z' } },
      { tag: 'path', attrs: { d: 'M8 10h.01' } },
      { tag: 'path', attrs: { d: 'M14 10h.01' } }
    ]
  },
  route: {
    nodes: [
      { tag: 'circle', attrs: { cx: '6', cy: '19', r: '2' } },
      { tag: 'circle', attrs: { cx: '18', cy: '5', r: '2' } },
      { tag: 'path', attrs: { d: 'M6 3v12a2 2 0 0 0 2 2h8.5' } },
      { tag: 'path', attrs: { d: 'M18 9v8' } }
    ]
  },
  logout: {
    nodes: [
      { tag: 'path', attrs: { d: 'M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4' } },
      { tag: 'path', attrs: { d: 'M16 17l5-5-5-5' } },
      { tag: 'path', attrs: { d: 'M21 12H9' } }
    ]
  },
  account_tree: {
    nodes: [
      { tag: 'circle', attrs: { cx: '6', cy: '6', r: '2' } },
      { tag: 'circle', attrs: { cx: '18', cy: '8', r: '2' } },
      { tag: 'circle', attrs: { cx: '18', cy: '18', r: '2' } },
      { tag: 'path', attrs: { d: 'M8 6h4a2 2 0 0 1 2 2v8' } },
      { tag: 'path', attrs: { d: 'M14 10h2' } },
      { tag: 'path', attrs: { d: 'M14 18h2' } }
    ]
  },
  delete: {
    nodes: [
      { tag: 'path', attrs: { d: 'M4 7h16' } },
      { tag: 'path', attrs: { d: 'M9 7V5a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2' } },
      { tag: 'path', attrs: { d: 'M7 7l1 12h8l1-12' } },
      { tag: 'path', attrs: { d: 'M10 11v5' } },
      { tag: 'path', attrs: { d: 'M14 11v5' } }
    ]
  },
  dataset: {
    nodes: [
      { tag: 'ellipse', attrs: { cx: '12', cy: '5', rx: '7', ry: '2.5' } },
      { tag: 'path', attrs: { d: 'M5 5v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5V5' } },
      { tag: 'path', attrs: { d: 'M5 11v6c0 1.4 3.1 2.5 7 2.5s7-1.1 7-2.5v-6' } }
    ]
  },
  analytics: {
    nodes: [
      { tag: 'path', attrs: { d: 'M4 19h16' } },
      { tag: 'path', attrs: { d: 'm6 15 4-4 3 2 5-6' } },
      { tag: 'circle', attrs: { cx: '6', cy: '15', r: '1' } },
      { tag: 'circle', attrs: { cx: '10', cy: '11', r: '1' } },
      { tag: 'circle', attrs: { cx: '13', cy: '13', r: '1' } },
      { tag: 'circle', attrs: { cx: '18', cy: '7', r: '1' } }
    ]
  },
  panel_left_close: {
    nodes: [
      { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
      { tag: 'path', attrs: { d: 'M9 4v16' } },
      { tag: 'path', attrs: { d: 'm15 9-3 3 3 3' } }
    ]
  },
  panel_left_open: {
    nodes: [
      { tag: 'rect', attrs: { x: '3', y: '4', width: '18', height: '16', rx: '2' } },
      { tag: 'path', attrs: { d: 'M9 4v16' } },
      { tag: 'path', attrs: { d: 'm13 9 3 3-3 3' } }
    ]
  },
  sun: {
    nodes: [
      { tag: 'circle', attrs: { cx: '12', cy: '12', r: '4' } },
      { tag: 'path', attrs: { d: 'M12 2v2' } },
      { tag: 'path', attrs: { d: 'M12 20v2' } },
      { tag: 'path', attrs: { d: 'm4.93 4.93 1.41 1.41' } },
      { tag: 'path', attrs: { d: 'm17.66 17.66 1.41 1.41' } },
      { tag: 'path', attrs: { d: 'M2 12h2' } },
      { tag: 'path', attrs: { d: 'M20 12h2' } },
      { tag: 'path', attrs: { d: 'm6.34 17.66-1.41 1.41' } },
      { tag: 'path', attrs: { d: 'm19.07 4.93-1.41 1.41' } }
    ]
  },
  moon: {
    nodes: [
      { tag: 'path', attrs: { d: 'M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z' } }
    ]
  },
  refresh: {
    nodes: [
      { tag: 'path', attrs: { d: 'M21 12a9 9 0 1 1-2.64-6.36' } },
      { tag: 'path', attrs: { d: 'M21 3v6h-6' } }
    ]
  },
  search: {
    nodes: [
      { tag: 'circle', attrs: { cx: '11', cy: '11', r: '7' } },
      { tag: 'path', attrs: { d: 'm20 20-3.5-3.5' } }
    ]
  },
  close: {
    nodes: [
      { tag: 'path', attrs: { d: 'M18 6 6 18' } },
      { tag: 'path', attrs: { d: 'm6 6 12 12' } }
    ]
  }
}

const icon = computed(() => ICONS[props.name] || null)
</script>

<style scoped>
.app-inline-icon {
  display: inline-block;
  width: 1em;
  height: 1em;
  vertical-align: middle;
  flex-shrink: 0;
}

.app-inline-icon--fallback {
  font-size: 0.9em;
  line-height: 1;
  text-align: center;
}
</style>
