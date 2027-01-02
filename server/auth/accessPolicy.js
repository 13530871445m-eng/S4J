const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

export const UNREGISTERED_ROUTE_PERMISSION = '__unregistered_route_denied__'

const RULES = [
  ['GET', /^\/api\/health$/, null, true],
  ['POST', /^\/api\/auth\/login$/, null, true],
  ['POST', /^\/api\/auth\/recovery\/(question|reset)$/, null, true],
  ['GET', /^\/api\/auth\/me$/, null],
  ['POST', /^\/api\/auth\/(logout|change-password)$/, null],
  ['POST', /^\/api\/auth\/recovery\/challenge$/, null],

  ['GET', /^\/api\/users$/, 'users.manage'],
  ['POST', /^\/api\/users$/, 'users.manage'],
  ['PATCH', /^\/api\/users\/[^/]+$/, 'users.manage'],
  ['POST', /^\/api\/users\/[^/]+\/(reset-password|revoke-sessions)$/, 'users.manage'],
  ['GET', /^\/api\/audit-logs$/, 'audit.read'],

  ['GET', /^\/api\/workbench\/(trust|overview|accidents)$/, 'workbench.read'],
  ['GET', /^\/api\/workbench\/telemetry\/(capabilities|snapshot|history)$/, 'monitor.read'],
  ['POST', /^\/api\/workbench\/telemetry\/replay$/, 'warning.manage'],
  ['GET', /^\/api\/workbench\/warnings$/, 'monitor.read'],
  ['POST', /^\/api\/workbench\/warnings\/[^/]+\/ack$/, 'warning.ack'],
  ['POST', /^\/api\/workbench\/warnings\/[^/]+\/actions$/, 'warning.manage'],
  ['GET', /^\/api\/workbench\/analysis\/[^/]+\/status$/, 'workbench.read'],
  ['POST', /^\/api\/workbench\/analysis$/, 'analysis.run'],
  ['POST', /^\/api\/workbench\/report\/docx$/, 'report.export'],

  ['GET', /^\/api\/scenario\/catalog$/, 'workbench.read'],
  ['POST', /^\/api\/scenario\/(trace|warning|barrier)\/evaluate$/, 'analysis.run'],
  ['POST', /^\/api\/scenario\/report\/docx$/, 'report.export'],

  ['GET', /^\/api\/(bootstrap|accidents|risk-points)$/, 'workbench.read'],
  ['GET', /^\/api\/gold-cases$/, 'workbench.read'],
  ['GET', /^\/api\/gold-cases\/[^/]+$/, 'workbench.read'],
  ['POST', /^\/api\/gold-cases\/[^/]+\/apply$/, 'data.edit'],
  ['GET', /^\/api\/source-backed-drafts$/, 'workbench.read'],
  ['GET', /^\/api\/source-backed-drafts\/[^/]+$/, 'workbench.read'],
  ['POST', /^\/api\/source-backed-drafts\/[^/]+\/apply$/, 'data.edit'],
  ['GET', /^\/api\/accidents\/curation-queue$/, 'workbench.read'],
  ['GET', /^\/api\/accidents\/snapshot-status$/, 'workbench.read'],
  ['POST', /^\/api\/accidents\/export-snapshot$/, 'data.edit'],
  ['GET', /^\/api\/accidents\/[^/]+(?:\/(measures|sessions|five-why))?$/, 'workbench.read'],
  ['POST', /^\/api\/accidents\/import$/, 'data.import'],
  ['PUT', /^\/api\/accidents\/[^/]+$/, 'data.edit'],
  ['POST', /^\/api\/accidents\/[^/]+\/(measures|sessions)$/, 'data.edit'],
  ['PUT', /^\/api\/accidents\/[^/]+\/(measures\/[^/]+|five-why)$/, 'data.edit'],
  ['POST', /^\/api\/accidents\/[^/]+\/investigation-report$/, 'report.export'],
  ['DELETE', /^\/api\/accidents$/, 'data.clear'],
  ['DELETE', /^\/api\/accidents\/[^/]+$/, 'data.clear'],
  ['POST', /^\/api\/risk-points$/, 'data.import'],
  ['PUT', /^\/api\/risk-points\/[^/]+$/, 'data.import'],
  ['DELETE', /^\/api\/risk-points\/[^/]+$/, 'data.clear'],
  ['DELETE', /^\/api\/workspace$/, 'data.clear'],

  ['GET', /^\/api\/lec\/config$/, 'workbench.read'],
  ['PUT', /^\/api\/lec\/config$/, 'model.manage'],
  ['GET', /^\/api\/ai\/config$/, 'model.manage'],
  ['PUT', /^\/api\/ai\/config$/, 'model.manage'],
  ['POST', /^\/api\/ai\/(trace|predict|solution)$/, 'analysis.run'],

  ['GET', /^\/api\/agent\/(sessions|sessions\/[^/]+\/messages|runs\/[^/]+|runs\/[^/]+\/events|artifacts\/[^/]+)$/, 'agent.use'],
  ['POST', /^\/api\/agent\/(sessions|sessions\/[^/]+\/messages|runs\/[^/]+\/(cancel|confirmations))$/, 'agent.use'],
  ['PATCH', /^\/api\/agent\/sessions\/[^/]+$/, 'agent.use'],
  ['DELETE', /^\/api\/agent\/sessions\/[^/]+$/, 'agent.use'],
  ['GET', /^\/api\/ai\/providers$/, 'model.manage'],
  ['POST', /^\/api\/ai\/providers$/, 'model.manage'],
  ['PATCH', /^\/api\/ai\/providers\/[^/]+$/, 'model.manage'],
  ['DELETE', /^\/api\/ai\/providers\/[^/]+$/, 'model.manage'],
  ['POST', /^\/api\/ai\/providers\/[^/]+\/test$/, 'model.manage'],

  ['POST', /^\/api\/reports\/parse$/, 'data.import'],
  ['GET', /^\/api\/trace\/full\/[^/]+$/, 'analysis.run'],
  ['POST', /^\/api\/trace\/cache\/clear$/, 'system.manage'],
  ['POST', /^\/api\/trace\/reverse$/, 'analysis.run'],
  ['POST', /^\/api\/predict\/forward$/, 'analysis.run'],

  ['POST', /^\/api\/bn\/(infer|intervene|inference|intervention|mpe)$/, 'analysis.run'],
  ['POST', /^\/api\/sensor\/refresh$/, 'analysis.run'],
  ['POST', /^\/api\/gnn\/similar$/, 'analysis.run'],
  ['GET', /^\/api\/validation\/summary$/, 'validation.read'],

  ['GET', /^\/api\/gnn\/export$/, 'model.manage'],
  ['GET', /^\/api\/gnn\/dependencies$/, 'model.manage'],
  ['GET', /^\/api\/gnn\/inference\/status$/, 'model.manage'],
  ['POST', /^\/api\/gnn\/(train|infer)$/, 'model.manage'],
  ['GET', /^\/api\/gnn\/(runs|train\/[^/]+)$/, 'model.manage'],

  ['POST', /^\/api\/(semantic\/similarity|trend\/forecast|causal\/(counterfactual|structural-learning))$/, 'analysis.run'],
  ['GET', /^\/api\/deps\/check$/, 'system.manage'],

  ['GET', /^\/api\/domains\/special-gas\/(materials|equipment-templates|scenarios)$/, 'workbench.read'],
  ['POST', /^\/api\/domains\/special-gas\/scenarios$/, 'analysis.run'],
  ['POST', /^\/api\/domains\/special-gas\/analysis-runs$/, 'analysis.run'],
  ['GET', /^\/api\/domains\/special-gas\/analysis-runs\/[^/]+(?:\/evidence)?$/, 'workbench.read'],
  ['POST', /^\/api\/domains\/special-gas\/analysis-runs\/[^/]+\/promote-risk-point$/, 'data.import'],
  ['POST', /^\/api\/domains\/special-gas\/analysis-runs\/[^/]+\/promote-measure$/, 'data.edit'],
  ['GET', /^\/api\/domains\/special-gas\/analysis-runs\/[^/]+\/related-cases$/, 'workbench.read'],
  ['GET', /^\/api\/measures$/, 'workbench.read'],
  ['PUT', /^\/api\/measures\/[^/]+$/, 'data.edit'],
  ['POST', /^\/api\/domains\/special-gas\/telemetry\/replay$/, 'analysis.run'],
  ['POST', /^\/api\/domains\/special-gas\/reports\/docx$/, 'report.export'],
  ['POST', /^\/api\/domains\/special-gas\/reports\/pdf$/, 'report.export'],
  ['POST', /^\/api\/domains\/special-gas\/analysis-runs\/[^/]+\/tradeoff$/, 'analysis.run'],
  ['POST', /^\/api\/domains\/special-gas\/analysis-runs\/[^/]+\/uncertainty$/, 'analysis.run'],
  ['GET', /^\/api\/domains\/special-gas\/copilot\/status$/, 'workbench.read'],
  ['POST', /^\/api\/domains\/special-gas\/copilot\/cloud-blocked$/, 'system.manage'],
  ['POST', /^\/api\/domains\/special-gas\/copilot\/chat$/, 'analysis.run'],
  ['POST', /^\/api\/domains\/special-gas\/copilot\/approve$/, 'data.edit'],
  ['POST', /^\/api\/domains\/special-gas\/knowledge-pack\/export$/, 'report.export'],
  ['POST', /^\/api\/domains\/special-gas\/knowledge-pack\/import$/, 'data.import'],
  ['GET', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/cases(?:\/[^/]+)?$/, 'validation.read'],
  ['POST', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/reviews$/, 'validation.annotate'],
  ['POST', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/(freeze|runs)$/, 'validation.run'],
  ['GET', /^\/api\/domains\/special-gas\/validation\/runs\/[^/]+$/, 'validation.read'],
  ['GET', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/reports\/latest$/, 'validation.read'],

  ['POST', /^\/api\/validation\/projects\/[^/]+\/(annotations|reviews)$/, 'validation.annotate'],
  ['POST', /^\/api\/validation\/projects\/[^/]+\/(freeze|run)$/, 'validation.run'],
  ['POST', /^\/api\/validation\/projects$/, 'validation.run'],
  ['POST', /^\/api\/validation\/reports\/[^/]+\/release$/, 'validation.release'],
  ['GET', /^\/api\/validation\/(projects|projects\/[^/]+\/cases(?:\/[^/]+)?|reports\/[^/]+)$/, 'validation.read']
]

export function resolveAccessPolicy(method, pathname) {
  const normalizedMethod = String(method || 'GET').toUpperCase()
  const normalizedPath = String(pathname || '')
  for (const [ruleMethod, pattern, permission, isPublic = false] of RULES) {
    if (ruleMethod && ruleMethod !== normalizedMethod) continue
    if (!pattern.test(normalizedPath)) continue
    return {
      public: isPublic,
      permission,
      csrf: !isPublic && STATE_CHANGING_METHODS.has(normalizedMethod)
    }
  }
  if (normalizedPath.startsWith('/api/')) {
    return {
      public: false,
      permission: UNREGISTERED_ROUTE_PERMISSION,
      csrf: STATE_CHANGING_METHODS.has(normalizedMethod)
    }
  }
  return {
    public: true,
    permission: null,
    csrf: false
  }
}

export { RULES, STATE_CHANGING_METHODS }
