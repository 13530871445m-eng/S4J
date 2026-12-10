<script setup>
import { onMounted } from 'vue'
import SpecialGasValidationReview from '../components/SpecialGasValidationReview.vue'
import { useSpecialGasValidationReviewStore } from '../stores/specialGasValidationReview.js'
const store = useSpecialGasValidationReviewStore()
onMounted(async () => {
  try {
    const cases = await store.loadCases()
    if (cases[0]?.caseId) await store.openCase(cases[0].caseId)
  } catch {}
})
</script>
<template><SpecialGasValidationReview :cases="store.cases" :packet="store.packet" :saving="store.saving" :immutable="store.immutable" @open-case="store.openCase" @submit="store.submit" /></template>
