export const DEFAULT_LEC_CONFIG = {
  version: 1,
  lScale: [
    { label: '完全可以预料', value: 10 },
    { label: '相当可能', value: 6 },
    { label: '可能但不经常', value: 3 },
    { label: '可能性小', value: 1 },
    { label: '很不可能', value: 0.5 },
    { label: '极不可能', value: 0.2 },
    { label: '实际不可能', value: 0.1 }
  ],
  eScale: [
    { label: '连续暴露', value: 10 },
    { label: '每天工作时间内暴露', value: 6 },
    { label: '每周一次或偶然暴露', value: 3 },
    { label: '每月一次暴露', value: 2 },
    { label: '每年几次暴露', value: 1 },
    { label: '非常罕见暴露', value: 0.5 }
  ],
  cScale: [
    { label: '大灾难多人死亡', value: 100 },
    { label: '灾难数人死亡', value: 40 },
    { label: '非常严重一人死亡', value: 15 },
    { label: '严重重伤', value: 7 },
    { label: '重大轻伤', value: 3 },
    { label: '引人注目需要救护', value: 1 }
  ],
  inference: {
    probabilityRules: 'Infer L from accident type, direct causes, indirect causes, and device context.',
    exposureRules: 'Infer E from operating stage, work type, and exposure frequency.',
    severityRules: 'Infer C from injuries, fatalities, and economic loss.'
  }
}
