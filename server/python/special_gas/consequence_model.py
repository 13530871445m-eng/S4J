"""
特种气体后果评估（v1.2 A10 + P0 时间序列线性插值越阈升级）

当前实现（v1）: 阈值比对（threshold comparison）
  - 输入: 时间序列 series: [{timeSeconds, cabinetPpm, roomPpm}] + zone ('room'|'cabinet')
          或标量观测浓度 concentrationPpm + 阈值参考（IDLH/AEGL/TLV/LEL 等，带来源定位）
  - 输出: thresholdCrossings 列表（含相邻时间步线性插值首次越阈时刻 timeSeconds、
          peakObservedPpm、durationAboveSeconds、crossed）+ eventTree 占位
  - 限制: 不估计点燃概率、不预测人员伤亡、不计算扩散范围

后期升级路线（v2）: 物理扩散模型 + Probit 毒理时间窗
  - 室内完全混合模型 → 高斯羽流 → Britter-McQuaid 重气模型
  - 详见选型对比文档: docs/research/research_special_gas_models.md
  - UI 文案保持"后果评估"，但需在说明中标注"当前为阈值比对"

参考:
  - CCPS (2000) Guidelines for Chemical Process Quantitative Risk Analysis, 2nd Ed.
  - Britter & McQuaid (1988) Workbook on the Dispersion of Dense Gases
"""


VALID_ZONES = ('room', 'cabinet')


def _extract_series_points(series, zone):
    points = []
    for index, item in enumerate(series):
        if not isinstance(item, dict):
            continue
        time_val = item.get('timeSeconds', item.get('time', float(index)))
        if zone == 'cabinet':
            ppm_val = item.get('cabinetPpm')
            if ppm_val is None:
                ppm_val = item.get('ppm', 0.0)
        else:
            ppm_val = item.get('roomPpm')
            if ppm_val is None:
                ppm_val = item.get('ppm', 0.0)
        points.append((float(time_val), float(ppm_val)))
    points.sort(key=lambda pair: pair[0])
    return points


def _analyze_series_crossing(points, threshold):
    peak_ppm = max(ppm for _, ppm in points)
    crossed = peak_ppm >= threshold
    crossing_time = None
    duration_above = 0.0

    if points[0][1] >= threshold:
        crossing_time = points[0][0]

    for (t0, c0), (t1, c1) in zip(points, points[1:]):
        dt = max(0.0, t1 - t0)
        if crossing_time is None and c0 < threshold <= c1:
            if c1 == c0 or dt == 0.0:
                crossing_time = t1
            else:
                crossing_time = t0 + (threshold - c0) / (c1 - c0) * dt

        if dt == 0.0:
            continue
        if c0 >= threshold and c1 >= threshold:
            duration_above += dt
        elif c0 < threshold <= c1:
            t_cross = t0 + (threshold - c0) / (c1 - c0) * dt
            duration_above += max(0.0, t1 - t_cross)
        elif c0 >= threshold > c1:
            t_cross = t0 + (c0 - threshold) / (c0 - c1) * dt
            duration_above += max(0.0, t_cross - t0)

    return peak_ppm, crossed, crossing_time, duration_above


def evaluate_consequence(payload):
    references = payload.get('thresholdReferences') or []
    if not references:
        return {
            'status': 'data-insufficient',
            'code': 'THRESHOLD_REFERENCE_REQUIRED',
            'thresholdCrossings': [],
            'limitations': ['缺少带来源定位的阈值，未执行后果判定']
        }

    default_zone = str(payload.get('zone') or 'room').strip().lower()
    if default_zone not in VALID_ZONES:
        raise ValueError(f'unsupported consequence zone: {default_zone}')

    raw_series = payload.get('series')
    has_series = isinstance(raw_series, list) and len(raw_series) > 0
    concentration = payload.get('concentrationPpm')
    if not has_series and concentration is None:
        return {
            'status': 'data-insufficient',
            'code': 'CONCENTRATION_REQUIRED',
            'thresholdCrossings': []
        }

    series_cache = {}
    crossings = []
    for reference in references:
        value = reference.get('valuePpm')
        source_ref = reference.get('sourceRef')
        source_locator = reference.get('sourceLocator')
        if value is None or not source_ref or not source_locator:
            return {
                'status': 'data-insufficient',
                'code': 'THRESHOLD_REFERENCE_INCOMPLETE',
                'thresholdCrossings': []
            }

        threshold = float(value)
        ref_zone = str(reference.get('zone') or default_zone).strip().lower()
        if ref_zone not in VALID_ZONES:
            ref_zone = default_zone

        if has_series:
            if ref_zone not in series_cache:
                series_cache[ref_zone] = _extract_series_points(raw_series, ref_zone)
            points = series_cache[ref_zone]
            if not points:
                return {
                    'status': 'data-insufficient',
                    'code': 'CONCENTRATION_REQUIRED',
                    'thresholdCrossings': []
                }
            peak_ppm, crossed, crossing_time, duration_above = _analyze_series_crossing(points, threshold)
        else:
            peak_ppm = float(concentration)
            crossed = peak_ppm >= threshold
            crossing_time = None
            duration_above = None

        crossings.append({
            'id': reference.get('id', ''),
            'label': reference.get('label', ''),
            'zone': ref_zone,
            'valuePpm': threshold,
            'observedPpm': float(peak_ppm),
            'peakObservedPpm': float(peak_ppm),
            'crossed': bool(crossed),
            'timeSeconds': float(crossing_time) if crossing_time is not None else None,
            'durationAboveSeconds': float(duration_above) if duration_above is not None else None,
            'sourceRef': source_ref,
            'sourceLocator': source_locator,
            'verificationStatus': reference.get('verificationStatus', 'candidate')
        })

    overall_peak = (
        max(item['peakObservedPpm'] for item in crossings)
        if crossings
        else (float(concentration) if concentration is not None else 0.0)
    )
    return {
        'status': 'complete',
        'materialId': payload.get('materialId'),
        'zone': default_zone,
        'peakObservedPpm': float(overall_peak),
        'thresholdCrossings': crossings,
        'eventTree': {'ignition': 'conditional-branch', 'probability': None},
        'limitations': [
            '未估计点燃概率，也不预测人员伤亡',
            '当前为阈值比对（含时间序列相邻时间步线性插值越阈时刻），未集成物理扩散模型（升级路线见 docs/research/research_special_gas_models.md）'
        ]
    }
