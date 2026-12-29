<script setup>
import { ref } from 'vue'
import FmeaTable from './FmeaTable.vue'
import HazopTable from './HazopTable.vue'
import LopaTable from './LopaTable.vue'
defineProps({ fmea: { type: Object, default: () => ({}) }, hazop: { type: Object, default: () => ({}) }, lopa: { type: Object, default: () => ({}) }, canWrite: { type: Boolean, default: false } })
const active = ref('fmea')
defineEmits(['open-evidence', 'promote'])
</script>
<template><section class="assessment-tabs"><nav><button v-for="tab in [['fmea','FMEA'],['hazop','HAZOP'],['lopa','LOPA']]" :key="tab[0]" type="button" :class="{active:active===tab[0]}" @click="active=tab[0]">{{ tab[1] }}</button></nav><FmeaTable v-if="active==='fmea'" :rows="fmea.rows" :can-write="canWrite" @open-evidence="$emit('open-evidence',$event)" @promote="$emit('promote',$event)" /><HazopTable v-else-if="active==='hazop'" :deviations="hazop.deviations" :can-write="canWrite" @open-evidence="$emit('open-evidence',$event)" @promote="$emit('promote',$event)" /><LopaTable v-else :result="lopa" :can-write="canWrite" @promote="$emit('promote',$event)" /></section></template>
<style scoped>.assessment-tabs { display:grid; gap:12px; } nav { display:flex; flex-wrap:wrap; gap:8px; } button { min-height:44px; padding:0 12px; border:1px solid var(--s4j-border); border-radius:var(--s4j-radius-control); color:var(--s4j-text-secondary); background:transparent; cursor:pointer; } button.active { color:var(--s4j-accent-soft); border-color:var(--s4j-accent); }</style>
