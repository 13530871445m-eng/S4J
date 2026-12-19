<script setup>
import { computed } from 'vue'
import { parseMarkdown } from '@/utils/safeMarkdown.js'

const props = defineProps({
  source: { type: String, default: '' }
})

const blocks = computed(() => parseMarkdown(props.source))
</script>

<template>
  <div class="safe-markdown">
    <template v-for="(block, index) in blocks" :key="index">
      <h3 v-if="block.type === 'heading' && block.level === 1"><template v-for="(node, nodeIndex) in block.inlines" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></h3>
      <h4 v-else-if="block.type === 'heading' && block.level === 2"><template v-for="(node, nodeIndex) in block.inlines" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></h4>
      <h5 v-else-if="block.type === 'heading' && block.level === 3"><template v-for="(node, nodeIndex) in block.inlines" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></h5>
      <h6 v-else-if="block.type === 'heading'"><template v-for="(node, nodeIndex) in block.inlines" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></h6>
      <pre v-else-if="block.type === 'code'"><code>{{ block.text }}</code></pre>
      <blockquote v-else-if="block.type === 'quote'"><template v-for="(node, nodeIndex) in block.inlines" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></blockquote>
      <component :is="block.ordered ? 'ol' : 'ul'" v-else-if="block.type === 'list'">
        <li v-for="(item, itemIndex) in block.items" :key="itemIndex">
          <template v-for="(node, nodeIndex) in item" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template>
        </li>
      </component>
      <div v-else-if="block.type === 'table'" class="table-scroll"><table>
        <thead>
          <tr>
            <th v-for="(cell, cellIndex) in block.header" :key="cellIndex"><template v-for="(node, nodeIndex) in cell" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, rowIndex) in block.rows" :key="rowIndex">
            <td v-for="(cell, cellIndex) in row" :key="cellIndex"><template v-for="(node, nodeIndex) in cell" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></td>
          </tr>
        </tbody>
      </table></div>
      <p v-else><template v-for="(node, nodeIndex) in block.inlines" :key="nodeIndex"><strong v-if="node.type === 'strong'">{{ node.text }}</strong><em v-else-if="node.type === 'em'">{{ node.text }}</em><code v-else-if="node.type === 'code'">{{ node.text }}</code><template v-else>{{ node.text }}</template></template></p>
    </template>
  </div>
</template>

<style scoped>
.safe-markdown { display: grid; gap: 8px; min-width: 0; white-space: normal; }
.safe-markdown h3, .safe-markdown h4, .safe-markdown h5, .safe-markdown h6, .safe-markdown p, .safe-markdown blockquote { margin: 0; }
.safe-markdown h3 { font-size: var(--s4j-text-lg); }
.safe-markdown h4, .safe-markdown h5, .safe-markdown h6 { font-size: var(--s4j-text-md); font-weight: var(--s4j-font-weight-bold); }
.safe-markdown p, .safe-markdown li { font-size: var(--s4j-text-md); line-height: var(--s4j-leading-relaxed); }
.safe-markdown ul, .safe-markdown ol { margin: 0; padding-left: 1.3em; }
.safe-markdown code { padding: 0 4px; border-radius: 4px; background: var(--s4j-surface-overlay-strong); font-family: var(--s4j-font-mono); font-size: 0.92em; }
.safe-markdown pre { margin: 0; overflow: auto; padding: 10px 12px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); background: var(--s4j-surface-muted); }
.safe-markdown pre code { padding: 0; background: transparent; }
.safe-markdown blockquote { padding: 8px 12px; border-left: 3px solid var(--s4j-accent); color: var(--s4j-text-secondary); background: var(--s4j-accent-bg); }
.table-scroll { max-width: 100%; overflow-x: auto; }
.safe-markdown table { width: max-content; min-width: 100%; border-collapse: collapse; font-size: var(--s4j-text-md); }
.safe-markdown th, .safe-markdown td { padding: 6px 8px; border: 1px solid var(--s4j-border); text-align: left; vertical-align: top; }
.safe-markdown th { background: var(--s4j-surface-overlay); }
</style>
