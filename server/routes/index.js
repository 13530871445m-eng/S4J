import { Router } from './router.js'
import { sendJson, sendNoContent } from '../httpUtils.js'
import registerAccidents from './accidents.js'
import registerGoldCases from './goldCases.js'
import registerSourceBacked from './sourceBacked.js'
import registerRiskPoints from './riskPoints.js'
import registerBn from './bn.js'
import registerGnn from './gnn.js'
import registerCore from './core.js'
import registerServices from './services.js'
import registerCausal from './causal.js'
import registerMeta from './meta.js'
import registerScenarioAnalysis from './scenarioAnalysis.js'
import registerWorkbench from './workbench.js'
import registerAuth from './auth.js'
import registerUsers from './users.js'
import registerAudit from './audit.js'
import registerValidation from './validation.js'
import registerReports from './reports.js'
import registerTrace from './trace.js'
import registerPrediction from './prediction.js'
import registerSpecialGas from './specialGas.js'
import registerSpecialGasValidation from './specialGasValidation.js'
import registerMeasures from './measures.js'
import registerAgent from './agent.js'

export function buildRouter(ctx) {
  const router = new Router()

  registerMeta(router, ctx)
  registerAccidents(router, ctx)
  registerGoldCases(router, ctx)
  registerSourceBacked(router, ctx)
  registerRiskPoints(router, ctx)
  registerBn(router, ctx)
  registerGnn(router, ctx)
  registerCore(router, ctx)
  registerServices(router, ctx)
  registerCausal(router, ctx)

  return router
}

export function buildApiRouter(ctx) {
  const router = new Router()

  registerAuth(router, ctx)
  registerUsers(router, ctx)
  registerAudit(router, ctx)
  registerValidation(router, ctx)
  registerWorkbench(router, ctx)
  registerScenarioAnalysis(router, ctx)
  registerMeta(router, ctx)
  registerAccidents(router, ctx)
  registerGoldCases(router, ctx)
  registerSourceBacked(router, ctx)
  registerRiskPoints(router, ctx)
  registerBn(router, ctx)
  registerGnn(router, ctx)
  registerCore(router, ctx)
  registerServices(router, ctx)
  registerCausal(router, ctx)
  registerReports(router, ctx)
  registerTrace(router, ctx)
  registerPrediction(router, ctx)
  registerSpecialGas(router, ctx)
  registerSpecialGasValidation(router, ctx)
  registerMeasures(router, ctx)
  if (ctx && ctx.agent) {
    registerAgent(router, ctx)
  }

  return router
}

export function buildScenarioRouter(ctx) {
  const router = new Router()
  registerScenarioAnalysis(router, ctx)
  return router
}

export function buildWorkbenchRouter(ctx) {
  const router = new Router()
  registerWorkbench(router, ctx)
  return router
}

export function buildAuthRouter(ctx) {
  const router = new Router()
  registerAuth(router, ctx)
  registerUsers(router, ctx)
  registerAudit(router, ctx)
  return router
}

export function buildValidationRouter(ctx) {
  const router = new Router()
  registerValidation(router, ctx)
  return router
}

export { Router }
