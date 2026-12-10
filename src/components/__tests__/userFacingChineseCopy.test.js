import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

const files = [
  'src/components/WorkbenchResultDrawer.vue',
  'src/components/AlgorithmSwitchPanel.vue',
  'src/components/BubbleAggregateCanvas.vue',
  'src/components/RiskPointEditor.vue',
  'src/components/workbench/MonitoringWarningPanel.vue',
  'src/components/workbench/WorkbenchHeader.vue',
  'src/components/AlgorithmValidationPanel.vue',
  'src/components/validation/ValidationReviewWorkspace.vue',
  'src/features/specialGas/pages/SpecialGasWorkspace.vue',
  'src/features/specialGas/components/SpecialGasTelemetryPanel.vue',
  'src/features/specialGas/components/SpecialGasEvidenceDrawer.vue',
  'src/features/specialGas/components/SpecialGasValidationReview.vue',
  'src/features/specialGas/components/SpecialGasResultSummary.vue'
]

describe('active user-facing copy', () => {
  it('does not expose internal English status or unfinished English prompt fragments', () => {
    const source = files.map((file) => readFileSync(file, 'utf8')).join('\n')
    expect(source).not.toContain('S4J SAFETY ANALYTICS')
    expect(source).not.toContain('SPECIAL GAS / SAFETY ANALYSIS')
    expect(source).not.toMatch(/\bJS fallback\b|\bLegacy\b|\bTop3\b|\bBow-tie\b|\bgeneric\b/)
    expect(source).not.toMatch(/>\s*(simulation|research|fallback|qualified|candidate)\s*</)
    expect(source).not.toContain('{{ model.releaseStatus }}')
    expect(source).not.toContain('{{ run.status ||')
    expect(source).not.toContain('internally-validated')
    expect(source).not.toContain("selected.validationStatus || 'candidate'")
    expect(source).not.toContain('�')
  })
})
