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

import math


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
        not_recommended = reference.get('notRecommended') is True or str(reference.get('status') or '').upper() == 'NR'
        if not_recommended:
            if not source_ref or not source_locator:
                return {
                    'status': 'data-insufficient',
                    'code': 'THRESHOLD_REFERENCE_INCOMPLETE',
                    'thresholdCrossings': []
                }
            crossings.append({
                'id': reference.get('id', ''),
                'label': reference.get('label', ''),
                'zone': str(reference.get('zone') or default_zone).strip().lower() or default_zone,
                'valuePpm': None,
                'observedPpm': None,
                'peakObservedPpm': None,
                'crossed': False,
                'notRecommended': True,
                'timeSeconds': None,
                'durationAboveSeconds': None,
                'sourceRef': source_ref,
                'sourceLocator': source_locator,
                'verificationStatus': reference.get('verificationStatus', 'candidate')
            })
            continue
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

    numeric_peaks = [item['peakObservedPpm'] for item in crossings if item.get('peakObservedPpm') is not None]
    overall_peak = (
        max(numeric_peaks)
        if numeric_peaks
        else (float(concentration) if concentration is not None else 0.0)
    )
    aegl_windows = _aegl_time_windows(payload, crossings, has_series, raw_series, default_zone, series_cache)
    probit = _evaluate_probit(payload, overall_peak, has_series, raw_series, default_zone)
    combustion = _silane_combustion_branch(payload, raw_series if has_series else None, overall_peak)
    return {
        'status': 'complete',
        'materialId': payload.get('materialId'),
        'zone': default_zone,
        'peakObservedPpm': float(overall_peak),
        'thresholdCrossings': crossings,
        'aeglWindows': aegl_windows,
        'probit': probit,
        'eventTree': combustion,
        'limitations': [
            '未估计点燃概率数值，也不预测人员伤亡',
            'AEGL 时间窗与 Probit 使用 candidate 来源；AEGL-1 = NR 的条目不参与数值越阈',
            '当前室内后果仍基于两区混合浓度序列，未集成室外扩散模型'
        ]
    }


def _aegl_bucket_minutes(duration_seconds):
    minutes = max(0.0, float(duration_seconds) / 60.0)
    for bucket in (10, 30, 60, 240, 480):
        if minutes <= bucket:
            return bucket
    return 480


def _aegl_time_windows(payload, crossings, has_series, raw_series, default_zone, series_cache):
    windows = []
    tables = payload.get('aeglTables') or {}
    duration = 0.0
    if has_series:
        points = series_cache.get(default_zone) or _extract_series_points(raw_series, default_zone)
        if points:
            duration = max(0.0, points[-1][0] - points[0][0])
    bucket = _aegl_bucket_minutes(duration if duration > 0 else 3600.0)
    for level in ('aegl1', 'aegl2', 'aegl3'):
        table = tables.get(level) or {}
        raw = table.get(str(bucket), table.get(bucket))
        if raw in (None, '', 'NR'):
            windows.append({
                'level': level.upper().replace('AEGL', 'AEGL-'),
                'durationMinutes': bucket,
                'valuePpm': None,
                'notRecommended': raw == 'NR' or (level == 'aegl1' and payload.get('aegl1') == 'NR'),
                'crossed': False
            })
            continue
        threshold = float(raw)
        peak = max((item.get('peakObservedPpm') or 0.0) for item in crossings) if crossings else 0.0
        windows.append({
            'level': level.upper().replace('AEGL', 'AEGL-'),
            'durationMinutes': bucket,
            'valuePpm': threshold,
            'notRecommended': False,
            'crossed': peak >= threshold,
            'peakObservedPpm': peak
        })
    return windows


def _evaluate_probit(payload, peak_ppm, has_series, raw_series, default_zone):
    spec = payload.get('probit') or {}
    required = ('a', 'b', 'n')
    if any(spec.get(key) is None for key in required):
        return {
            'status': 'data-insufficient',
            'code': 'PROBIT_COEFFICIENTS_REQUIRED',
            'probability': None,
            'limitations': ['缺少带来源定位的 Probit 系数，未计算致死概率']
        }
    if not spec.get('sourceRef') or not spec.get('sourceLocator'):
        return {
            'status': 'data-insufficient',
            'code': 'PROBIT_SOURCE_REQUIRED',
            'probability': None
        }
    duration_min = 1.0
    concentration = float(peak_ppm or 0.0)
    if has_series:
        points = _extract_series_points(raw_series, default_zone)
        if points:
            duration_min = max((points[-1][0] - points[0][0]) / 60.0, 1.0 / 60.0)
            concentration = max(ppm for _, ppm in points)
    if concentration <= 0:
        return {'status': 'complete', 'probit': None, 'probability': 0.0, 'sourceRef': spec.get('sourceRef'), 'verificationStatus': spec.get('verificationStatus', 'candidate')}
    dose = (concentration ** float(spec['n'])) * duration_min
    probit = float(spec['a']) + float(spec['b']) * math.log(dose)
    # Standard normal CDF via erf; research-grade only.
    probability = 0.5 * (1.0 + math.erf((probit - 5.0) / math.sqrt(2.0)))
    return {
        'status': 'complete',
        'probit': probit,
        'probability': min(1.0, max(0.0, probability)),
        'concentrationPpm': concentration,
        'durationMinutes': duration_min,
        'sourceRef': spec.get('sourceRef'),
        'sourceLocator': spec.get('sourceLocator'),
        'verificationStatus': spec.get('verificationStatus', 'candidate'),
        'limitations': ['Probit 系数为 candidate，未完成 TNO 原件人工签字']
    }


def _silane_combustion_branch(payload, series, peak_ppm):
    material_id = str(payload.get('materialId') or '')
    lfl_ppm = payload.get('lflPpm')
    if lfl_ppm is None and payload.get('lowerVolumeFraction') is not None:
        lfl_ppm = float(payload.get('lowerVolumeFraction')) * 1_000_000.0
    if material_id != 'silane-v1' or lfl_ppm in (None, ''):
        return {'ignition': 'conditional-branch', 'probability': None, 'branch': 'not-applicable'}
    cabinet_peak = float(peak_ppm or 0.0)
    if series:
        cabinet_peak = max(float(item.get('cabinetPpm', item.get('ppm', 0.0)) or 0.0) for item in series)
    lfl = float(lfl_ppm)
    if cabinet_peak >= lfl:
        branch = 'combustion-possible'
    elif cabinet_peak >= 0.25 * lfl:
        branch = 'flammable-alarm'
    else:
        branch = 'below-lfl'
    return {
        'ignition': 'conditional-branch',
        'probability': None,
        'branch': branch,
        'cabinetPeakPpm': cabinet_peak,
        'lflPpm': lfl,
        'limitations': ['硅烷燃爆分支只比较浓度与 LFL/25% LEL，不给出点燃概率']
    }
