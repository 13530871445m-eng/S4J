import { registerAccidentTools } from './accidentTools.js'
import { registerWorkbenchTools } from './workbenchTools.js'
import { registerTraceTools } from './traceTools.js'
import { registerScenarioTools } from './scenarioTools.js'
import { registerTrustTools } from './trustTools.js'
import { registerTelemetryTools } from './telemetryTools.js'
import { registerResearchAgentTools } from './researchTools.js'
import { registerBnAgentTools } from './bnTools.js'

export function registerCoreAgentTools(registry, dependencies) {
  registerAccidentTools(registry, dependencies)
  registerWorkbenchTools(registry, dependencies)
  registerTraceTools(registry, dependencies)
  registerScenarioTools(registry, dependencies)
  registerTrustTools(registry, dependencies)
  registerTelemetryTools(registry, dependencies)
}

export function registerAllAgentTools(registry, dependencies) {
  registerCoreAgentTools(registry, dependencies)
  registerBnAgentTools(registry, dependencies)
  registerResearchAgentTools(registry, dependencies)
}

export {
  registerAccidentTools,
  registerWorkbenchTools,
  registerTraceTools,
  registerScenarioTools,
  registerTrustTools,
  registerTelemetryTools,
  registerResearchAgentTools,
  registerBnAgentTools
}
