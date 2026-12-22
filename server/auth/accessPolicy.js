const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE'])

const RULES = [
  ['GET', /^\/api\/health$/, null, true],
  ['POST', /^\/api\/auth\/login$/, null, true],
  ['POST', /^\/api\/auth\/recovery\/(question|reset)$/, null, true],
  ['GET', /^\/api\/auth\/me$/, null],
  ['POST', /^\/api\/auth\/(logout|change-password)$/, null],
  ['POST', /^\/api\/auth\/recovery\/challenge$/, null],

  [null, /^\/api\/users(?:\/|$)/, 'users.manage'],
  ['GET', /^\/api\/audit-logs$/, 'audit.read'],

  ['GET', /^\/api\/workbench\/(trust|overview|accidents)$/, 'workbench.read'],
  ['GET', /^\/api\/workbench\/telemetry\/(capabilities|snapshot|history)$/, 'monitor.read'],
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
  [null, /^\/api\/ai\/config$/, 'model.manage'],
  ['POST', /^\/api\/ai\/(trace|predict|solution)$/, 'analysis.run'],

  ['GET', /^\/api\/agent\/(sessions|sessions\/[^/]+\/messages|runs\/[^/]+|runs\/[^/]+\/events|artifacts\/[^/]+)$/, 'agent.use'],
  ['POST', /^\/api\/agent\/(sessions|sessions\/[^/]+\/messages|runs\/[^/]+\/(cancel|confirmations))$/, 'agent.use'],
  ['PATCH', /^\/api\/agent\/sessions\/[^/]+$/, 'agent.use'],
  ['DELETE', /^\/api\/agent\/sessions\/[^/]+$/, 'agent.use'],
  [null, /^\/api\/ai\/providers(?:\/|$)/, 'model.manage'],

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
  ['POST', /^\/api\/domains\/special-gas\/telemetry\/replay$/, 'analysis.run'],
  ['POST', /^\/api\/domains\/special-gas\/reports\/docx$/, 'report.export'],
  ['GET', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/cases(?:\/[^/]+)?$/, 'validation.read'],
  ['POST', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/reviews$/, 'validation.annotate'],
  ['POST', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/(freeze|runs)$/, 'validation.run'],
  ['GET', /^\/api\/domains\/special-gas\/validation\/runs\/[^/]+$/, 'validation.read'],
  ['GET', /^\/api\/domains\/special-gas\/validation\/projects\/[^/]+\/reports\/latest$/, 'validation.read'],

  ['POST', /^\/api\/validation\/projects\/[^/]+\/(annotations|reviews)$/, 'validation.annotate'],
  ['POST', /^\/api\/validation\/projects\/[^/]+\/(freeze|run)$/, 'validation.run'],
  ['POST', /^\/api\/validation\/projects$/, 'validation.run'],
  ['POST', /^\/api\/validation\/reports\/[^/]+\/release$/, 'validation.release'],
  ['GET', /^\/api\/validation(?:\/|$)/, 'validation.read']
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
  return {
    public: !normalizedPath.startsWith('/api/'),
    permission: null,
    csrf: normalizedPath.startsWith('/api/') && STATE_CHANGING_METHODS.has(normalizedMethod)
  }
}

export { RULES, STATE_CHANGING_METHODS }
