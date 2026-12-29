import math
import random

if __package__:
    from .release_model import calculate_release
    from .room_concentration import simulate_two_zone
else:
    from release_model import calculate_release
    from room_concentration import simulate_two_zone


def _percentile(values, fraction):
    ordered = sorted(values)
    if not ordered:
        return None
    position = (len(ordered) - 1) * fraction
    lower = math.floor(position)
    upper = math.ceil(position)
    if lower == upper:
        return ordered[lower]
    weight = position - lower
    return ordered[lower] * (1.0 - weight) + ordered[upper] * weight


def _rank(values):
    order = sorted(range(len(values)), key=lambda index: values[index])
    result = [0.0] * len(values)
    for rank, index in enumerate(order):
        result[index] = float(rank + 1)
    return result


def _correlation(first, second):
    first_mean = sum(first) / len(first)
    second_mean = sum(second) / len(second)
    numerator = sum((a - first_mean) * (b - second_mean) for a, b in zip(first, second))
    first_norm = math.sqrt(sum((a - first_mean) ** 2 for a in first))
    second_norm = math.sqrt(sum((b - second_mean) ** 2 for b in second))
    return 0.0 if first_norm == 0.0 or second_norm == 0.0 else numerator / (first_norm * second_norm)


def _physical_outcome(payload, values):
    target = payload.get('target')
    if target not in ('release', 'concentration'):
        return None
    merged = dict(payload.get('baseline') or {})
    merged.update(values)
    if target == 'release':
        return float(calculate_release(merged)['massFlowKgS'])
    return float(simulate_two_zone(merged)['roomPpm'][-1])


def run_uncertainty(payload, iterations=1000, seed=20260714):
    iterations = int(iterations)
    if iterations <= 0:
        raise ValueError('iterations must be positive')
    baseline = payload.get('baseline') or {}
    ranges = payload.get('ranges') or {}
    distributions = payload.get('distributions') or {}
    if not ranges:
        raise ValueError('ranges are required')
    rng = random.Random(seed)
    sampled = {name: [] for name in ranges}
    outcomes = []
    for _ in range(iterations):
        values = {}
        for name, limits in ranges.items():
            if not isinstance(limits, (list, tuple)) or len(limits) != 2:
                raise ValueError(f'invalid range for {name}')
            low, high = float(limits[0]), float(limits[1])
            if low > high:
                low, high = high, low
            distribution = distributions.get(name, 'uniform')
            if distribution not in ('uniform', 'triangular'):
                raise ValueError(f'undeclared distribution for {name}: {distribution}')
            if distribution == 'triangular':
                mode = float(payload.get('modes', {}).get(name, (low + high) / 2.0))
                value = rng.triangular(low, high, mode)
            else:
                value = rng.uniform(low, high)
            sampled[name].append(value)
            values[name] = value
        physical = _physical_outcome(payload, values)
        if physical is not None:
            outcomes.append(physical)
            continue
        normalized = []
        for name, value in values.items():
            base = float(baseline.get(name, 1.0))
            normalized.append(value / base if base else value)
        outcomes.append(sum(normalized) / len(normalized))
    ranked_outcomes = _rank(outcomes)
    sensitivity = []
    for name, values in sampled.items():
        sensitivity.append({'parameter': name, 'spearmanRho': _correlation(_rank(values), ranked_outcomes), 'sampleCount': iterations})
    sensitivity.sort(key=lambda item: abs(item['spearmanRho']), reverse=True)
    target = payload.get('target')
    if target == 'release':
        outcome_model = 'release-mass-flow'
        limitations = ['蒙特卡洛调用稳态孔口模型，只扰动声明的输入分布。']
    elif target == 'concentration':
        outcome_model = 'room-ppm'
        limitations = ['蒙特卡洛调用两区混合模型，只扰动声明的输入分布。']
    else:
        outcome_model = 'input-width'
        limitations = ['未指定 release 或 concentration，排序只反映参数区间相对基线的宽度。']
    return {
        'status': 'complete',
        'iterations': iterations,
        'seed': seed,
        'outcomeModel': outcome_model,
        'p5': _percentile(outcomes, 0.05),
        'p50': _percentile(outcomes, 0.50),
        'p95': _percentile(outcomes, 0.95),
        'sensitivityRanking': sensitivity,
        'limitations': limitations
    }


def _lhs_samples(ranges, iterations, seed):
    try:
        from scipy.stats.qmc import LatinHypercube
    except ImportError as error:
        raise ValueError('sensitivity v2 requires scipy LatinHypercube') from error
    names = list(ranges)
    sampler = LatinHypercube(d=len(names), seed=int(seed))
    unit = sampler.random(n=int(iterations))
    rows = []
    for sample in unit:
        values = {}
        for index, name in enumerate(names):
            low, high = float(ranges[name][0]), float(ranges[name][1])
            if low > high:
                low, high = high, low
            values[name] = low + float(sample[index]) * (high - low)
        rows.append(values)
    return names, rows


def _evaluate_rows(payload, rows):
    outcomes = []
    for values in rows:
        physical = _physical_outcome(payload, values)
        if physical is not None:
            outcomes.append(physical)
            continue
        baseline = payload.get('baseline') or {}
        normalized = []
        for name, value in values.items():
            base = float(baseline.get(name, 1.0))
            normalized.append(value / base if base else value)
        outcomes.append(sum(normalized) / max(len(normalized), 1))
    return outcomes


def _sobol_indices(payload, names, ranges, iterations, seed):
    try:
        import numpy as np
        from scipy.stats.qmc import Sobol
    except ImportError as error:
        raise ValueError('sensitivity v2 requires numpy and scipy Sobol') from error
    dim = len(names)
    sampler = Sobol(d=dim * 2, scramble=True, seed=int(seed))
    draws = max(int(iterations), 8)
    sample = sampler.random(n=draws)
    matrix_a = sample[:, :dim]
    matrix_b = sample[:, dim:]

    def scale(matrix):
        rows = []
        for sample_row in matrix:
            values = {}
            for index, name in enumerate(names):
                low, high = float(ranges[name][0]), float(ranges[name][1])
                if low > high:
                    low, high = high, low
                values[name] = low + float(sample_row[index]) * (high - low)
            rows.append(values)
        return rows

    ya = np.asarray(_evaluate_rows(payload, scale(matrix_a)), dtype=float)
    yb = np.asarray(_evaluate_rows(payload, scale(matrix_b)), dtype=float)
    variance = float(np.var(np.concatenate([ya, yb]), ddof=1)) if draws > 1 else 0.0
    indices = []
    for index, name in enumerate(names):
        matrix_ab = matrix_a.copy()
        matrix_ab[:, index] = matrix_b[:, index]
        yab = np.asarray(_evaluate_rows(payload, scale(matrix_ab)), dtype=float)
        if variance <= 0:
            first = 0.0
            total = 0.0
        else:
            first = float(np.mean(yb * (yab - ya)) / variance)
            total = float(0.5 * np.mean((ya - yab) ** 2) / variance)
        indices.append({'parameter': name, 'firstOrder': first, 'totalOrder': total})
    indices.sort(key=lambda item: abs(item['totalOrder']), reverse=True)
    return indices


def run_uncertainty_v2(payload, iterations=128, seed=20260714):
    iterations = int(iterations)
    if iterations <= 0:
        raise ValueError('iterations must be positive')
    ranges = payload.get('ranges') or {}
    if not ranges:
        raise ValueError('ranges are required')
    names, rows = _lhs_samples(ranges, iterations, seed)
    outcomes = _evaluate_rows(payload, rows)
    ranked_outcomes = _rank(outcomes)
    sensitivity = []
    for name in names:
        values = [row[name] for row in rows]
        sensitivity.append({'parameter': name, 'spearmanRho': _correlation(_rank(values), ranked_outcomes), 'sampleCount': iterations})
    sensitivity.sort(key=lambda item: abs(item['spearmanRho']), reverse=True)
    sobol = _sobol_indices(payload, names, ranges, min(iterations, 64), seed)
    return {
        'status': 'complete',
        'schemaVersion': 'sensitivity-v2',
        'method': 'lhs-sobol',
        'iterations': iterations,
        'seed': seed,
        'p5': _percentile(outcomes, 0.05),
        'p50': _percentile(outcomes, 0.50),
        'p95': _percentile(outcomes, 0.95),
        'sensitivityRanking': sensitivity,
        'sobolIndices': sobol,
        'limitations': ['LHS/Sobol 使用声明区间的均匀映射，结果为研究级不确定性排序']
    }


def _series_value(sample, location):
    if location in ('room',):
        return float(sample.get('roomPpm', sample.get('ppm', 0.0)) or 0.0)
    return float(sample.get('cabinetPpm', sample.get('ppm', 0.0)) or 0.0)


def _trip_time(series, threshold, voting, detector_count, delay_seconds):
    votes_needed = {'1oo1': 1, '1oo2': 1, '2oo2': 2, '2oo3': 2}.get(voting, 1)
    detector_count = max(int(detector_count), votes_needed)
    for sample in series:
        hits = 0
        for detector_index in range(detector_count):
            # Location series is shared; later detectors carry a declared stagger to model imperfect coincidence.
            stagger = delay_seconds * detector_index
            if float(sample.get('timeSeconds', 0.0)) + 1e-12 >= stagger and _series_value(sample, sample.get('_location', 'cabinet-exhaust')) >= threshold:
                hits += 1
        if hits >= votes_needed:
            return float(sample.get('timeSeconds', 0.0))
    return None


def scan_interlock_tradeoff(payload):
    series = payload.get('series') or []
    if not series:
        raise ValueError('series is required')
    threshold = float(payload.get('thresholdPpm') or 0.0)
    if threshold <= 0:
        raise ValueError('thresholdPpm must be positive')
    delay = float(payload.get('detectorDelaySeconds') or 0.0)
    locations = payload.get('detectorLocations') or ['cabinet-exhaust', 'cabinet-interior', 'room']
    policies = payload.get('votingPolicies') or ['1oo1', '1oo2', '2oo2', '2oo3']
    rows = []
    for location in locations:
        located = [{**sample, '_location': location} for sample in series]
        peak = max(_series_value(sample, location) for sample in located)
        for voting in policies:
            detector_count = 1 if voting == '1oo1' else 3 if voting == '2oo3' else 2
            trip = _trip_time(located, threshold, voting, detector_count, delay)
            missed = trip is None and peak >= threshold
            spurious_weight = {'1oo1': 1.0, '1oo2': 0.55, '2oo3': 0.35, '2oo2': 0.2}[voting]
            delayed = 0.0 if trip is None else trip
            rows.append({
                'voting': voting,
                'detectorLocation': location,
                'detectorCount': detector_count,
                'tripTimeSeconds': trip,
                'missedTrip': missed,
                'spuriousTripScore': spurious_weight,
                'shutdownDelayScore': delayed,
                'peakPpm': peak
            })
    ranked = sorted(rows, key=lambda item: (
        item['tripTimeSeconds'] is None,
        item['missedTrip'],
        item['shutdownDelayScore'] if item['tripTimeSeconds'] is not None else float('inf'),
        item['spuriousTripScore']
    ))
    return {
        'status': 'complete',
        'schemaVersion': 'interlock-tradeoff-v1',
        'thresholdPpm': threshold,
        'candidates': rows,
        'recommended': ranked[0] if ranked else None,
        'limitations': [
            '防误切停产与联锁切源双衡为研究级扫描，不代表现场 SIL 验证',
            '未完成人工原件签字的规范条款保持 candidate'
        ]
    }
