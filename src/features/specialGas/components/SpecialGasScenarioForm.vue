<script setup>
import S4jButton from '@/components/ui/S4jButton.vue'
import { FAB_CABINET_PRESETS, FAB_P2_PRESETS, findFabCabinetPreset } from '../config/fabCabinetPresets.js'
import { cabinetLopaHasCommonCause, withCabinetLopaCommonCause } from '../../../../shared/domain/specialGas/defaultCabinetLopa.js'
import { SPECIAL_GAS_MATERIALS } from '../../../../shared/domain/specialGas/materialCatalog.js'
import { quantityToSi } from '../../../../shared/domain/specialGas/units.js'

const props = defineProps({ draft: { type: Object, default: () => ({}) }, materials: { type: Array, default: () => [] }, equipment: { type: Array, default: () => [] } })
const emit = defineEmits(['update:draft', 'save'])
const LIQUEFIED_MATERIALS = new Set(['phosphine-v1', 'arsine-v1', 'ammonia-v1'])

function saturationTemperatureAt(material, pressurePa) {
  const boiling = Number(material?.properties?.boilingPointK)
  const hv = Number(material?.properties?.heatOfVaporizationJKg)
  const molar = Number(material?.properties?.molarMassKgMol)
  if (!(boiling > 0) || !(hv > 0) || !(molar > 0) || !(pressurePa > 0)) return null
  const rSpecific = 8.314462618 / molar
  const value = 1 / (1 / boiling - (rSpecific / hv) * Math.log(pressurePa / 101325))
  return Number.isFinite(value) && value > 0 ? value : null
}

function liquidStateFeasible(materialId, draft) {
  const material = SPECIAL_GAS_MATERIALS.find((item) => item.id === materialId)
  if (!material) return false
  try {
    const pressurePa = quantityToSi(draft?.leak?.upstreamPressure, 'Pa')
    const temperatureK = quantityToSi(draft?.leak?.temperature, 'K')
    const saturationK = saturationTemperatureAt(material, pressurePa)
    return saturationK !== null && temperatureK <= saturationK * (1 + 1e-6)
  } catch {
    return false
  }
}

function selectMaterial(event) {
  const materialId = event.target.value
  const next = clonePlain(props.draft || {})
  next.materialId = materialId
  if (LIQUEFIED_MATERIALS.has(materialId) || next.schemaVersion === 'special-gas-scenario-v2') {
    next.schemaVersion = 'special-gas-scenario-v2'
    // Store liquefied only when the current (T, P_up) actually supports a liquid state; otherwise gas.
    const liquefied = LIQUEFIED_MATERIALS.has(materialId) && liquidStateFeasible(materialId, next)
    next.storage = liquefied
      ? { phase: 'liquefied', fillFraction: next.storage?.phase === 'liquefied' && next.storage?.fillFraction ? next.storage.fillFraction : 0.8 }
      : { phase: 'gas', fillFraction: null }
  }
  emit('update:draft', next)
}

function clonePlain(value) {
  return value == null ? {} : JSON.parse(JSON.stringify(value))
}
function valueAt(path, fallback = '') {
  return path.split('.').reduce((value, key) => value?.[key], props.draft) ?? fallback
}
function update(path, value) {
  const next = clonePlain(props.draft || {})
  const keys = path.split('.')
  let target = next
  while (keys.length > 1) target = target[keys.shift()] ||= {}
  target[keys[0]] = value
  emit('update:draft', next)
}
function numberInput(path, event) {
  update(path, Number(event.target.value))
}
function applyPreset(id) {
  const preset = findFabCabinetPreset(id)
  if (preset) emit('update:draft', clonePlain(preset.draft))
}
function toggleCommonCause(event) {
  const next = clonePlain(props.draft || {})
  next.lopa = withCabinetLopaCommonCause(next.lopa, event.target.checked)
  emit('update:draft', next)
}
</script>

<template>
  <form class="special-gas-form" @submit.prevent="emit('save')">
    <fieldset class="preset-fieldset">
      <legend>气柜预设工况</legend>
      <div class="preset-list">
        <button v-for="preset in FAB_CABINET_PRESETS" :key="preset.id" type="button" class="preset-button" :data-preset-id="preset.id" @click="applyPreset(preset.id)">
          {{ preset.label }}
        </button>
        <button v-for="preset in FAB_P2_PRESETS" :key="preset.id" type="button" class="preset-button" :data-preset-id="preset.id" @click="applyPreset(preset.id)">
          {{ preset.label }}
        </button>
      </div>
    </fieldset>
    <div class="field"><label for="material-id">物质</label><select id="material-id" :value="valueAt('materialId')" @change="selectMaterial"><option value="" disabled>请选择物质</option><option v-for="item in materials" :key="item.id" :value="item.id">{{ item.name }}</option></select></div>
    <div class="field"><label for="equipment-template-id">设备模板</label><select id="equipment-template-id" :value="valueAt('equipmentTemplateId')" @change="update('equipmentTemplateId', $event.target.value)"><option value="" disabled>请选择设备</option><option v-for="item in equipment" :key="item.id" :value="item.id">{{ item.name }}</option></select></div>
    <div class="field"><label for="leak-diameter">泄漏孔径</label><div class="unit-input"><input id="leak-diameter" type="number" inputmode="decimal" step="any" :value="valueAt('leak.diameter.value')" @input="numberInput('leak.diameter.value', $event)" @change="numberInput('leak.diameter.value', $event)" /><span data-unit="mm">mm</span></div></div>
    <p v-if="Number(valueAt('leak.diameter.value')) <= 0" class="field-error" role="alert">泄漏孔径必须大于 0</p>
    <div class="field"><label for="upstream-pressure">上游压力</label><div class="unit-input"><input id="upstream-pressure" type="number" inputmode="decimal" step="any" :value="valueAt('leak.upstreamPressure.value')" @input="numberInput('leak.upstreamPressure.value', $event)" @change="numberInput('leak.upstreamPressure.value', $event)" /><span data-unit="MPa">MPa</span></div></div>
    <div class="field"><label for="downstream-pressure">下游压力</label><div class="unit-input"><input id="downstream-pressure" type="number" inputmode="decimal" step="any" :value="valueAt('leak.downstreamPressure.value')" @input="numberInput('leak.downstreamPressure.value', $event)" @change="numberInput('leak.downstreamPressure.value', $event)" /><span data-unit="Pa">Pa</span></div></div>
    <div class="field"><label for="temperature">温度</label><div class="unit-input"><input id="temperature" type="number" inputmode="decimal" step="any" :value="valueAt('leak.temperature.value')" @input="numberInput('leak.temperature.value', $event)" @change="numberInput('leak.temperature.value', $event)" /><span data-unit="C">°C</span></div></div>
    <div class="field"><label for="cabinet-volume">气柜容积</label><div class="unit-input"><input id="cabinet-volume" type="number" inputmode="decimal" step="any" :value="valueAt('environment.cabinetVolume.value')" @input="numberInput('environment.cabinetVolume.value', $event)" @change="numberInput('environment.cabinetVolume.value', $event)" /><span data-unit="m3">m³</span></div></div>
    <div class="field"><label for="room-volume">房间容积</label><div class="unit-input"><input id="room-volume" type="number" inputmode="decimal" step="any" :value="valueAt('environment.roomVolume.value')" @input="numberInput('environment.roomVolume.value', $event)" @change="numberInput('environment.roomVolume.value', $event)" /><span data-unit="m3">m³</span></div></div>
    <div class="field"><label for="exhaust-flow">排风量</label><div class="unit-input"><input id="exhaust-flow" type="number" inputmode="decimal" step="any" :value="valueAt('environment.exhaustFlow.value')" @input="numberInput('environment.exhaustFlow.value', $event)" @change="numberInput('environment.exhaustFlow.value', $event)" /><span data-unit="m3/h">m³/h</span></div></div>
    <div class="field"><label for="detector-delay">探测延迟</label><div class="unit-input"><input id="detector-delay" type="number" inputmode="decimal" step="any" :value="valueAt('barriers.detectorDelaySeconds')" @input="numberInput('barriers.detectorDelaySeconds', $event)" @change="numberInput('barriers.detectorDelaySeconds', $event)" /><span data-unit="s">s</span></div></div>
    <div class="field"><label for="shutdown-delay">切断延迟</label><div class="unit-input"><input id="shutdown-delay" type="number" inputmode="decimal" step="any" :value="valueAt('barriers.shutdownDelaySeconds')" @input="numberInput('barriers.shutdownDelaySeconds', $event)" @change="numberInput('barriers.shutdownDelaySeconds', $event)" /><span data-unit="s">s</span></div></div>
    <div class="field"><label for="removal-efficiency">尾气处理效率</label><div class="unit-input"><input id="removal-efficiency" type="number" inputmode="decimal" min="0" max="1" step="0.01" :value="valueAt('barriers.tailGasRemovalEfficiency')" @input="numberInput('barriers.tailGasRemovalEfficiency', $event)" @change="numberInput('barriers.tailGasRemovalEfficiency', $event)" /><span data-unit="ratio">0–1</span></div></div>
    <div class="field checkbox-field"><label for="lopa-common-cause"><input id="lopa-common-cause" type="checkbox" :checked="cabinetLopaHasCommonCause(draft.lopa)" @change="toggleCommonCause" />探测器与切断阀共用独立组（共因）</label></div>
    <div class="field"><label for="interlock-voting">联锁表决</label><select id="interlock-voting" :value="valueAt('interlockPolicy.voting', '1oo1')" @change="update('interlockPolicy.voting', $event.target.value)"><option value="1oo1">1oo1</option><option value="1oo2">1oo2</option><option value="2oo2">2oo2</option><option value="2oo3">2oo3</option></select></div>
    <div class="field"><label for="detector-count">探测器数量</label><div class="unit-input"><input id="detector-count" type="number" inputmode="numeric" min="1" max="8" step="1" :value="valueAt('interlockPolicy.detectorCount', 1)" @input="numberInput('interlockPolicy.detectorCount', $event)" @change="numberInput('interlockPolicy.detectorCount', $event)" /><span data-unit="count">台</span></div></div>
    <S4jButton type="submit">保存场景</S4jButton>
  </form>
</template>

<style scoped>
.special-gas-form { display: grid; gap: 12px; }
.preset-fieldset { margin: 0; padding: 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); }
.preset-list { display: flex; flex-wrap: wrap; gap: 8px; }
.preset-button { min-height: 40px; padding: 0 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-text-primary); background: var(--s4j-surface-overlay); font-size: 16px; }
.field { display: grid; gap: 5px; }
label, legend { color: var(--s4j-text-secondary); font-size:var(--s4j-text-md); }
input,select { width: 100%; min-height: 44px; padding: 0 10px; border: 1px solid var(--s4j-border); border-radius: var(--s4j-radius-control); color: var(--s4j-text-primary); background: var(--s4j-surface-overlay); font-size: 16px; }
.unit-input { display: grid; grid-template-columns: minmax(0,1fr) auto; align-items: center; gap: 8px; }
.unit-input span { color: var(--s4j-accent-soft); font-size:var(--s4j-text-base); white-space: nowrap; }
.checkbox-field label { display: flex; align-items: center; gap: 8px; min-height: 44px; font-size: 16px; }
.checkbox-field input { width: auto; min-height: 20px; }
.field-error { margin: 0; color: var(--risk-high); font-size: 16px; }
</style>
