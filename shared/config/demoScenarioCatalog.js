const freezeScenario = (scenario) => Object.freeze({
  ...scenario,
  context: Object.freeze({ ...scenario.context, potentialAccidentTypes: Object.freeze([...scenario.context.potentialAccidentTypes]) }),
  sensorKeyframes: Object.freeze(scenario.sensorKeyframes.map((frame) => Object.freeze({
    ...frame,
    sensors: Object.freeze(frame.sensors.map((sensor) => Object.freeze({ ...sensor })))
  })))
})

export const DEMO_SCENARIO_CATALOG = Object.freeze([
  freezeScenario({
    id: 'reactor-overpressure',
    durationMs: 12000,
    context: { equipment: '反应器', operation: '反应控制', potentialAccidentTypes: ['爆炸'] },
    sensorKeyframes: [
      { atMs: 0, sensors: [{ sensorId: 'reactor-pressure', type: 'pressure', value: 0.62, unit: 'MPa', status: 'normal' }, { sensorId: 'reactor-temperature', type: 'temperature', value: 185, unit: '°C', status: 'normal' }] },
      { atMs: 8000, sensors: [{ sensorId: 'reactor-pressure', type: 'pressure', value: 0.88, unit: 'MPa', status: 'warning' }, { sensorId: 'reactor-temperature', type: 'temperature', value: 210, unit: '°C', status: 'warning' }] }
    ]
  }),
  freezeScenario({
    id: 'tank-leak-fire',
    durationMs: 12000,
    context: { equipment: '储存容器', operation: '储运作业', potentialAccidentTypes: ['泄漏'] },
    sensorKeyframes: [
      { atMs: 0, sensors: [{ sensorId: 'tank-level', type: 'level', value: 72, unit: '%', status: 'normal' }, { sensorId: 'voc-detector', type: 'gas', value: 4, unit: 'ppm', status: 'normal' }] },
      { atMs: 7000, sensors: [{ sensorId: 'tank-level', type: 'level', value: 66, unit: '%', status: 'warning' }, { sensorId: 'voc-detector', type: 'gas', value: 28, unit: 'ppm', status: 'warning' }] }
    ]
  }),
  freezeScenario({
    id: 'confined-space-poisoning',
    durationMs: 12000,
    context: { equipment: '受限空间', operation: '检维修', potentialAccidentTypes: ['中毒窒息'] },
    sensorKeyframes: [
      { atMs: 0, sensors: [{ sensorId: 'oxygen-detector', type: 'oxygen', value: 20.9, unit: '%VOL', status: 'normal' }, { sensorId: 'h2s-detector', type: 'gas', value: 0, unit: 'ppm', status: 'normal' }] },
      { atMs: 6000, sensors: [{ sensorId: 'oxygen-detector', type: 'oxygen', value: 17.2, unit: '%VOL', status: 'critical' }, { sensorId: 'h2s-detector', type: 'gas', value: 32, unit: 'ppm', status: 'critical' }] }
    ]
  })
])

export function getDemoScenarioById(id) {
  return DEMO_SCENARIO_CATALOG.find((scenario) => scenario.id === id)
}
