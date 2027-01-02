"""
特种气体后果评估（v1.2 A10 + P0 时间序列线性插值越阈升级）

当前实现（v1）: 阈值比对（threshold comparison）
  - 输入: 时间序列 series: [{timeSeconds, cabinetPpm, roomPpm}] + zone ('room'|'cabinet')
          或标量观测浓度 concentrationPpm + 阈值参考（IDLH/AEGL/TLV/LEL 等，带来源定位）
  - 输出: thresholdCrossings 列表（含相邻时间步线性插值首次越阈时刻 timeSeconds、
          peakObservedPpm、durationAboveSeconds、crossed）+ eventTree 占位
  - 限制: 不估计点燃概率数值、不计算扩散范围；Probit 仅在提供带来源系数时给出研究级致死概率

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
    combustion = _combustion_branch(payload, raw_series if has_series else None, overall_peak, default_zone)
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
            '未估计点燃概率数值；Probit 仅在提供带来源系数时给出研究级致死概率',
            'AEGL 时间窗与 Probit 使用 candidate 来源；AEGL-1 = NR 的条目不参与数值越阈，缺失时长按已声明的最短更长时长保守替代',
            '当前室内后果仍基于两区混合浓度序列，未集成室外扩散模型'
        ]
    }


def _aegl_bucket_minutes(duration_seconds):
    minutes = max(0.0, float(duration_seconds) / 60.0)
    for bucket in (10, 30, 60, 240, 480):
        if minutes <= bucket:
            return bucket
    return 480


def _resolve_aegl_entry(table, bucket):
    raw = table.get(str(bucket), table.get(bucket))
    if raw is not None:
        return raw, bucket, 'exact'
    declared = sorted(int(key) for key in table.keys() if str(key).isdigit())
    for candidate in declared:
        if candidate >= bucket:
            return table.get(str(candidate), table.get(candidate)), candidate, 'conservative-longer-duration'
    return None, None, 'not-declared'


def _aegl_time_windows(payload, crossings, has_series, raw_series, default_zone, series_cache):
    windows = []
    tables = payload.get('aeglTables') or {}
    duration = 0.0
    peak = 0.0
    if has_series:
        points = series_cache.get(default_zone) or _extract_series_points(raw_series, default_zone)
        if points:
            duration = max(0.0, points[-1][0] - points[0][0])
            peak = max(ppm for _, ppm in points)
    else:
        scalar = payload.get('concentrationPpm')
        if scalar is not None:
            peak = float(scalar)
        else:
            zone_crossings = [item for item in crossings if (item.get('zone') or default_zone) == default_zone]
            peak = max((item.get('peakObservedPpm') or 0.0) for item in zone_crossings) if zone_crossings else 0.0
    bucket = _aegl_bucket_minutes(duration if duration > 0 else 3600.0)
    for level in ('aegl1', 'aegl2', 'aegl3'):
        table = tables.get(level) or {}
        raw, declared_bucket, basis = _resolve_aegl_entry(table, bucket)
        label = level.upper().replace('AEGL', 'AEGL-')
        if raw in (None, '', 'NR'):
            windows.append({
                'level': label,
                'durationMinutes': bucket,
                'declaredDurationMinutes': declared_bucket,
                'durationBasis': basis,
                'valuePpm': None,
                'notRecommended': raw == 'NR' or (level == 'aegl1' and payload.get('aegl1') == 'NR'),
                'crossed': False,
                'peakObservedPpm': peak
            })
            continue
        threshold = float(raw)
        windows.append({
            'level': label,
            'durationMinutes': bucket,
            'declaredDurationMinutes': declared_bucket,
            'durationBasis': basis,
            'valuePpm': threshold,
            'notRecommended': False,
            'crossed': peak >= threshold,
            'peakObservedPpm': peak
        })
    return windows


def _concentration_mass_factor(payload):
    """mg/m3 per ppm-v at the stated temperature and pressure."""
    molar_mass = payload.get('molarMassKgMol')
    if molar_mass in (None, ''):
        return None
    molar_mass = float(molar_mass)
    temperature = float(payload.get('temperatureK', 298.15))
    pressure = float(payload.get('pressurePa', 101325.0))
    if molar_mass <= 0 or temperature <= 0 or pressure <= 0:
        return None
    return pressure * molar_mass / (8.314462618 * temperature)


def _dose_integral(points, exponent):
    """Exact integral of C(t)^n dt (minutes) for piecewise-linear concentration."""
    total = 0.0
    for (t0, c0), (t1, c1) in zip(points, points[1:]):
        dt_min = max(0.0, float(t1) - float(t0)) / 60.0
        if dt_min <= 0:
            continue
        c0 = max(0.0, float(c0))
        c1 = max(0.0, float(c1))
        if abs(c1 - c0) <= 1e-12:
            total += (c0 ** exponent) * dt_min
        elif abs(exponent + 1.0) <= 1e-12:
            if c0 <= 0 or c1 <= 0:
                continue
            total += dt_min * (math.log(c1) - math.log(c0)) / (c1 - c0)
        else:
            total += dt_min * ((c1 ** (exponent + 1.0)) - (c0 ** (exponent + 1.0))) / ((exponent + 1.0) * (c1 - c0))
    return total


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
    unit = str(spec.get('concentrationUnit') or spec.get('unit') or 'ppm').strip().lower()
    if unit not in ('ppm', 'ppm-v', 'mg/m3', 'mg/m³'):
        return {
            'status': 'data-insufficient',
            'code': 'PROBIT_UNIT_UNSUPPORTED',
            'probability': None,
            'limitations': [f'不支持的 Probit 浓度单位: {unit}']
        }
    scale = 1.0
    if unit in ('mg/m3', 'mg/m³'):
        factor = _concentration_mass_factor(payload)
        if factor is None or factor <= 0:
            return {
                'status': 'data-insufficient',
                'code': 'PROBIT_MOLAR_MASS_REQUIRED',
                'probability': None,
                'limitations': ['Probit 系数使用 mg/m³ 时需提供 molarMassKgMol 以换算 ppm-v']
            }
        scale = factor
    exponent = float(spec['n'])
    points = _extract_series_points(raw_series, default_zone) if has_series else None
    if points and len(points) >= 2:
        scaled = [(time, max(0.0, ppm) * scale) for time, ppm in points]
        dose = _dose_integral(scaled, exponent)
        duration_min = max((points[-1][0] - points[0][0]) / 60.0, 1.0 / 60.0)
        zone_peak_ppm = max(0.0, max(ppm for _, ppm in points))
        peak_scaled = max(value for _, value in scaled)
        dose_method = 'time-integrated'
    else:
        duration_min = float(payload.get('exposureDurationMinutes') or payload.get('durationMinutes') or 1.0)
        if points:
            zone_peak_ppm = max(0.0, float(points[0][1]))
        else:
            zone_peak_ppm = float(peak_ppm or 0.0)
        peak_scaled = zone_peak_ppm * scale
        dose = (peak_scaled ** exponent) * duration_min
        dose_method = 'rectangular-scalar'
    concentration_unit = 'mg/m3' if unit in ('mg/m3', 'mg/m³') else 'ppm'
    if dose <= 0:
        return {
            'status': 'complete',
            'probit': None,
            'probability': 0.0,
            'concentrationPpm': zone_peak_ppm,
            'concentrationUnit': concentration_unit,
            'peakConcentration': peak_scaled,
            'integratedDose': 0.0,
            'doseMethod': dose_method,
            'durationMinutes': duration_min,
            'sourceRef': spec.get('sourceRef'),
            'verificationStatus': spec.get('verificationStatus', 'candidate')
        }
    probit = float(spec['a']) + float(spec['b']) * math.log(dose)
    # Standard normal CDF via erf; research-grade only.
    probability = 0.5 * (1.0 + math.erf((probit - 5.0) / math.sqrt(2.0)))
    return {
        'status': 'complete',
        'probit': probit,
        'probability': min(1.0, max(0.0, probability)),
        'concentrationPpm': zone_peak_ppm,
        'concentrationUnit': concentration_unit,
        'peakConcentration': peak_scaled,
        'integratedDose': dose,
        'doseMethod': dose_method,
        'doseUnit': f'{concentration_unit}^{exponent:g}*min',
        'durationMinutes': duration_min,
        'sourceRef': spec.get('sourceRef'),
        'sourceLocator': spec.get('sourceLocator'),
        'verificationStatus': spec.get('verificationStatus', 'candidate'),
        'limitations': [
            'Probit 系数为 candidate，未完成 TNO 原件人工签字',
            '剂量按所选区域浓度时间序列积分 ∫C(t)^n dt（分钟），非峰值×总时长'
        ]
    }


def _combustion_branch(payload, series, peak_ppm, zone):
    material_id = str(payload.get('materialId') or '') or None
    lfl_ppm = payload.get('lflPpm')
    if lfl_ppm is None and payload.get('lowerVolumeFraction') is not None:
        lfl_ppm = float(payload.get('lowerVolumeFraction')) * 1_000_000.0
    if lfl_ppm in (None, '') or float(lfl_ppm) <= 0:
        return {'ignition': 'conditional-branch', 'probability': None, 'branch': 'not-applicable', 'materialId': material_id}
    lfl = float(lfl_ppm)
    key = 'cabinetPpm' if zone == 'cabinet' else 'roomPpm'
    zone_peak = float(peak_ppm or 0.0)
    if series:
        values = [float(item.get(key, item.get('ppm', 0.0)) or 0.0) for item in series if isinstance(item, dict)]
        if values:
            zone_peak = max(values)
    if zone_peak >= lfl:
        branch = 'combustion-possible'
    elif zone_peak >= 0.25 * lfl:
        branch = 'flammable-alarm'
    else:
        branch = 'below-lfl'
    return {
        'ignition': 'conditional-branch',
        'probability': None,
        'branch': branch,
        'materialId': material_id,
        'ignitionMode': 'pyrophoric' if payload.get('pyrophoric') is True else 'flammable',
        'zone': zone,
        'zonePeakPpm': zone_peak,
        'lflPpm': lfl,
        'limitations': ['燃爆分支只比较所选区域浓度与 LFL/25% LEL，不给出点燃概率']
    }
